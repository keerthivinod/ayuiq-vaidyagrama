/**
 * AyuIQ — Main Application Server
 * Version: 1.0.0
 * Intelligent Patient Admissions Agent
 */

const { config, printStartupReport, validateConfigOrExit } = require('./config');
const { logger } = require('./utils/logger');
const { BRAND } = require('./branding');

// ─────────────────────────────────────────────────────────────
// SENTRY — initialise before everything else to catch all errors
// ─────────────────────────────────────────────────────────────

if (config.monitoring.sentry_dsn) {
  const Sentry = require('@sentry/node');
  Sentry.init({
    dsn: config.monitoring.sentry_dsn,
    environment: config.app.env,
    release: `${BRAND.name}@${BRAND.version}`,
  });
  logger.info('Sentry error tracking enabled');
}

const express = require('express');
const { Pool } = require('pg');

const {
  helmetMiddleware,
  corsMiddleware,
  apiLimiter,
  authLimiter,
  webhookLimiter,
  requestId,
  requestLogger,
  sanitiseMiddleware,
  errorHandler,
  notFoundHandler,
} = require('./middleware/security');

const app = express();

// ─────────────────────────────────────────────────────────────
// DATABASE — connection pool
// ─────────────────────────────────────────────────────────────

let db = null;

async function connectDB() {
  // Demo mode is explicit rather than accidental. Without it, a DATABASE_URL
  // pointing at a PostgreSQL that is not running costs a five-second
  // connection timeout on every start before falling back — long enough to
  // look broken when someone is watching.
  if (config.app.demo_mode) {
    logger.warn('DEMO MODE — serving the in-memory demo dataset. No data is persisted.');
    return;
  }

  if (!config.database.url) {
    logger.warn('DATABASE_URL not configured — running in MOCK MODE (no data persisted)');
    return;
  }

  const pool = new Pool({
    connectionString: config.database.url,
    min: config.database.pool_min,
    max: config.database.pool_max,
    ssl: config.database.ssl ? { rejectUnauthorized: false } : false,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    db = pool;

    // Patient-data reads are audited through this pool. Without it the
    // middleware silently records nothing.
    require('./middleware/phi_audit').setAuditPool(pool);

    logger.info('PostgreSQL connected', {
      pool_min: config.database.pool_min,
      pool_max: config.database.pool_max,
    });
  } catch (err) {
    logger.error('PostgreSQL connection failed — falling back to MOCK MODE', { error: err.message });
    db = null;
  }

  // Handle pool errors gracefully
  pool.on('error', (err) => {
    logger.error('PostgreSQL pool error', { error: err.message });
  });
}

// ─────────────────────────────────────────────────────────────
// MIDDLEWARE STACK — order matters
// ─────────────────────────────────────────────────────────────

app.set('trust proxy', 1); // Trust first proxy (required for Cloud Run / load balancers)

app.use(requestId);           // Attach unique request ID
app.use(helmetMiddleware);     // Security headers
app.use(corsMiddleware);       // CORS
// Retain the raw body so webhook HMAC signatures (WhatsApp, Instagram,
// Stripe) can be verified. Signatures are computed over the exact bytes
// received, so re-serialising the parsed object would not reproduce them.
app.use(express.json({
  limit: '10mb', // 10MB for medical reports
  verify: (req, res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ extended: true })); // Parse form data
app.use(sanitiseMiddleware);   // Strip dangerous characters
app.use(requestLogger);        // Log all requests

// ─────────────────────────────────────────────────────────────
// MOUNT ROUTES
// ─────────────────────────────────────────────────────────────

function mountRoutes() {
  const prefix = `/api/${config.app.api_version}`;

  // ── Auth (stricter rate limit) ──────────────────────────────
  app.use(`${prefix}/auth`, authLimiter, require('./routes/auth')(db));

  // ── Core API (standard rate limit) ─────────────────────────
  app.use(`${prefix}/cases`,      apiLimiter, require('./routes/cases')(db));

  // The payments module declares its routes as '/payments/...' and
  // '/drafts/...', so it mounts at the API root rather than under a
  // segment. It was previously mounted at BOTH `${prefix}/payments` and
  // `${prefix}/drafts`, producing the doubled paths
  // /api/v1/payments/payments and /api/v1/drafts/drafts, while
  // /api/v1/drafts and /api/v1/payments — the paths any client would
  // reasonably call — returned 404.
  app.use(prefix,                 apiLimiter, require('./routes/payments')(db));
  app.use(`${prefix}/operations`, apiLimiter, require('./routes/operations')(db));
  app.use(`${prefix}/admin`,      apiLimiter, require('./routes/admin')(db));
  app.use(`${prefix}/rooms`,     apiLimiter, require('./routes/rooms')(db));
  app.use(`${prefix}/rates`,     apiLimiter, require('./routes/rates')(db));
  app.use(`${prefix}/forms`,     apiLimiter, require('./routes/forms')(db));
  app.use(`${prefix}/consultations`, apiLimiter, require('./routes/consultations')(db));
  app.use(`${prefix}/agents`,      apiLimiter, require('./routes/agents')(db));
  app.use(`${prefix}/reports`,    apiLimiter, require('./routes/reports')(db));
  app.use(`${prefix}/notifications`, apiLimiter, require('./routes/notifications')(db));

  // ── Outreach & after-care ───────────────────────────────────
  // The unsubscribe link is mounted first and without sign-in: it is
  // clicked from an email footer by someone who has no account here.
  const outreachRoutes = require('./routes/outreach');
  app.use(`${prefix}/outreach/unsubscribe`, webhookLimiter, outreachRoutes.publicRouter(db));
  app.use(`${prefix}/outreach`, apiLimiter, outreachRoutes(db));

  // ── Room Management System (Replaces Checkfront) ─────────────────
  app.use(`${prefix}/roomsys`,  apiLimiter, require('./routes/room_management')(db));

  // ── Message Analysis ────────────────────────────────────────
  app.post(`${prefix}/messages/analyze`, apiLimiter, async (req, res) => {
    const { message_content, attachments = [], case_id } = req.body;
    if (!message_content) return res.status(400).json({ error: 'message_content is required' });

    try {
      const { analyzeMessage } = require('./message_analyzer');
      const { classifyAndScore } = require('./classifier');
      const analysis = analyzeMessage(message_content, attachments);
      const classification = classifyAndScore(analysis);

      let draft = null;
      if (case_id) {
        try {
          const { generateDraftResponse } = require('./ai_engine');
          const kb = require('./knowledge_base.json');
          draft = await generateDraftResponse(db, case_id, message_content, kb);
        } catch (e) {
          logger.error('Draft generation failed', { error: e.message, case_id });
        }
      }

      res.json({ analysis, classification, draft });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── WhatsApp ────────────────────────────────────────────────
  //
  // WhatsApp now goes through channels/whatsapp.js -> channels/index.js,
  // the same path as SMS, Instagram and voice.
  //
  // It previously acknowledged the message and forwarded the raw payload
  // to a separate n8n agent, so the hospital's busiest channel skipped RAG
  // grounding, patient memory, sentiment detection, the confidence scorer
  // with its clinical hard-blocks, autonomy tiering, and the learning
  // loop. The webhook also accepted unsigned payloads, so anyone who knew
  // the URL could inject fabricated patient messages.
  app.get(`${prefix}/webhook/whatsapp`, (req, res) => {
    require('./channels/whatsapp').verifyWebhook(req, res);
  });

  app.post(`${prefix}/webhook/whatsapp`, webhookLimiter, (req, res) => {
    require('./channels/whatsapp').handleWebhook(
      req, res, db, req.headers['x-tenant-id'] || 'default'
    );
  });

  // ── Phase 5 Channel Webhooks ────────────────────────────────
  // Instagram DM
  app.get(`${prefix}/webhook/instagram`, (req, res) => {
    require('./channels/instagram').verifyWebhook(req, res);
  });
  app.post(`${prefix}/webhook/instagram`, webhookLimiter, (req, res) => {
    require('./channels/instagram').handleWebhook(req, res, db, req.headers['x-tenant-id'] || 'default');
  });

  // SMS — Twilio
  app.post(`${prefix}/webhook/sms/twilio`, webhookLimiter, (req, res) => {
    require('./channels/sms').handleTwilioWebhook(req, res, db, req.headers['x-tenant-id'] || 'default');
  });

  // SMS — Exotel
  app.post(`${prefix}/webhook/sms/exotel`, webhookLimiter, (req, res) => {
    require('./channels/sms').handleExotelWebhook(req, res, db, req.headers['x-tenant-id'] || 'default');
  });

  // Voice — Exotel call recording callback
  app.post(`${prefix}/webhook/voice/exotel`, webhookLimiter, (req, res) => {
    require('./channels/voice').handleExotelCallback(req, res, db, req.headers['x-tenant-id'] || 'default');
  });

  // Voice — Twilio call status callback
  app.post(`${prefix}/webhook/voice/twilio`, webhookLimiter, (req, res) => {
    require('./channels/voice').handleTwilioCallback(req, res, db, req.headers['x-tenant-id'] || 'default');
  });

  app.post(`${prefix}/webhook/enquiry-form`, webhookLimiter, async (req, res) => {
    const { name, email, phone, country, message, health_condition } = req.body;

    if (!db) return res.json({ success: true, message: 'Received (mock mode)', case_id: 'mock-001' });

    try {
      const patient = await db.query(
        `INSERT INTO patients (name, email, phone, country)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (email) DO UPDATE SET name=COALESCE($1,patients.name)
         RETURNING id`,
        [name, email, phone, country]
      );
      const caseResult = await db.query(
        `INSERT INTO cases (patient_id, health_condition, channel) VALUES ($1,$2,'WEBSITE_FORM') RETURNING id`,
        [patient.rows[0].id, health_condition || message]
      );
      const caseId = caseResult.rows[0].id;
      await Promise.all([
        db.query('INSERT INTO patient_journey (case_id, stage) VALUES ($1,$2)', [caseId, 'inquiry']),
        message && db.query(
          'INSERT INTO messages (case_id, sender_type, channel, content) VALUES ($1,$2,$3,$4)',
          [caseId, 'PATIENT', 'WEBSITE_FORM', message]
        ),
      ].filter(Boolean));

      logger.info('Website enquiry received', { case_id: caseId, country });
      res.json({ success: true, case_id: caseId });
    } catch (err) {
      logger.error('Enquiry form error', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // ── Tenants (super_admin) ────────────────────────────────────
  app.use(`${prefix}/tenants`,    apiLimiter, require('./routes/tenants')(db));

  // ── Phase 10: Self-serve onboarding wizard ──────────────────
  app.use(`${prefix}/onboarding`, apiLimiter, require('./onboarding/self_serve')(db));

  // ── Central Brain — AI analytics & knowledge engine ─────────
  app.use(`${prefix}/brain`,      apiLimiter, require('./routes/brain')(db));

  // ── Live Agent Console ──────────────────────────────────────
  // Runs the real understanding → classification → grounding → drafting →
  // autonomy pipeline on a message typed in now, and returns every stage.
  app.use(`${prefix}/agent`, apiLimiter, require('./routes/agent')(db));

  // ── Dashboard V2 Analytics ──────────────────────────────────
  // ── Dashboard routes (temporary disabled)
  // app.use(`${prefix}/dashboard`, apiLimiter, require('./routes/dashboard')(db));

  // ── Intake Forms + Medical File Upload ──────────────────────
  app.use(`${prefix}`,           apiLimiter, require('./routes/intake')(db));

  // ── Dashboard Stats (legacy) ─────────────────────────────────
  app.get(`${prefix}/dashboard/stats`, apiLimiter, async (req, res) => {
    if (!db) {
      const mock = require('./mock_data');
      const demoStore = require('./demo/store');
      const closed = ['closed', 'discharged', 'post_discharge_followup'];
      const open = mock.CASES.filter((c) => !closed.includes(c.status));

      // Arrivals inside the next three days, matching the SQL path's window.
      const today = new Date().toISOString().slice(0, 10);
      const horizon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

      return res.json({
        high_priority: open.filter((c) => c.priority === 'HIGH').length,
        medium_priority: open.filter((c) => c.priority === 'MEDIUM').length,
        pending_approvals: mock.DRAFTS.filter((d) => d.status === 'PENDING').length,
        sla_breaches: mock.CASES.filter((c) => c.sla_breached).length,
        upcoming_arrivals: mock.CASES.filter(
          (c) => c.arrival_request_date >= today && c.arrival_request_date <= horizon
        ).length,
        unread_notifications: mock.NOTIFICATIONS.filter((n) => !n.is_read).length,
        active_patients: mock.OCCUPANCY.filter((o) => o.status === 'IN_HOUSE').length,
        pending_followups: mock.FOLLOWUPS.filter((f) => f.status === 'PENDING').length,
        occupancy_percent: demoStore.occupancyRate(),
        revenue_to_date: Math.round(demoStore.revenueToDate()),
      });
    }
    try {
      const [high, medium, drafts, sla, arrivals, notifs, active, followups] = await Promise.all([
        db.query("SELECT COUNT(*) FROM cases WHERE priority='HIGH' AND status NOT IN ('closed','discharged')"),
        db.query("SELECT COUNT(*) FROM cases WHERE priority='MEDIUM' AND status NOT IN ('closed','discharged')"),
        db.query("SELECT COUNT(*) FROM draft_replies WHERE status='PENDING'"),
        db.query("SELECT COUNT(*) FROM cases WHERE sla_breached=TRUE AND status='new_inquiry'"),
        db.query("SELECT COUNT(*) FROM cases WHERE arrival_request_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '3 days'"),
        db.query("SELECT COUNT(*) FROM team_notifications WHERE is_read=FALSE"),
        db.query("SELECT COUNT(*) FROM cases WHERE status='treatment_stay'"),
        db.query("SELECT COUNT(*) FROM followups WHERE status='PENDING'"),
      ]);
      res.json({
        high_priority:        parseInt(high.rows[0].count),
        medium_priority:      parseInt(medium.rows[0].count),
        pending_approvals:    parseInt(drafts.rows[0].count),
        sla_breaches:         parseInt(sla.rows[0].count),
        upcoming_arrivals:    parseInt(arrivals.rows[0].count),
        unread_notifications: parseInt(notifs.rows[0].count),
        active_patients:      parseInt(active.rows[0].count),
        pending_followups:    parseInt(followups.rows[0].count),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Health Check (shallow — for load balancer liveness probes) ─
  app.get(`${prefix}/health`, (req, res) => {
    res.json({
      status: 'ok',
      product: BRAND.name,
      version: BRAND.version,
      mode: db ? 'live' : 'mock',
      hospital: config.hospital.name,
      // Whether the agent has a working provider, not which one. This
      // endpoint is unauthenticated - a load balancer has to reach it -
      // and it was publishing the vendor and the exact model to anyone
      // who asked. Which model is in use stays available to signed-in
      // staff on the Integrations screen, and in the logs.
      ai: config.ai.chat_api_key ? 'ready' : 'unconfigured',
      semantic_memory: config.ai.embedding_api_key ? 'vector' : 'keyword_fallback',
      channels: {
        whatsapp: !!(config.whatsapp.enabled && config.whatsapp.access_token),
        email: !!(config.email.gmail_refresh_token || config.email.smtp_host),
        voice: !!(config.voice.enabled && config.voice.exotel_api_key),
      },
      timestamp: new Date().toISOString(),
    });
  });

  // ── Deep Health Check (for ops dashboards + uptime monitors) ─
  const { deepHealthHandler } = require('./monitoring/health');
  app.get(`${prefix}/health/deep`, (req, res) => deepHealthHandler(req, res, db));

  // ── Demo controls ───────────────────────────────────────────
  // Only mounted when there is no database, so these can never touch
  // patient data or appear on a production deployment.
  if (!db) {
    const demoStore = require('./demo/store');

    app.get(`${prefix}/demo/status`, (req, res) => {
      res.json({
        demo_mode: true,
        message: 'In-memory dataset. Nothing is persisted; restart or reset to restore it.',
        counts: Object.fromEntries(
          Object.entries(demoStore.collections).map(([name, value]) => [
            name.toLowerCase(),
            Array.isArray(value) ? value.length : 1,
          ])
        ),
        occupancy_percent: demoStore.occupancyRate(),
        login: {
          email: config.auth.mock_admin_email,
          hint: 'Password is MOCK_ADMIN_PASSWORD from the environment.',
        },
      });
    });

    // Restores the seed. Lets a demo be re-run from a clean slate without
    // restarting the process.
    app.post(`${prefix}/demo/reset`, (req, res) => {
      demoStore.reset();
      logger.info('Demo dataset reset to seed');
      res.json({ success: true, message: 'Demo data restored to its starting state.' });
    });
  }

  // ── Static hosting ──────────────────────────────────────────
  // The booking page and the staff console were never served by this
  // process: both existed on disk with no route to reach them.
  const path = require('path');
  const publicDir = path.join(__dirname, 'public');
  const dashboardDist = path.join(__dirname, 'dashboard', 'dist');

  // ── Static pages ────────────────────────────────
  //
  // `admin_rooms.html` is still a single-file page carrying its behaviour
  // in one inline <script> and a set of inline onclick handlers. The
  // application's script-src is 'self', which blocks both, so without an
  // exception the page renders and nothing responds to a click.
  //
  // The booking page no longer needs it. Its script lives in
  // public/book.js and the page has no inline handlers, so it runs under
  // the strict policy like the rest of the application. admin_rooms.html
  // is the last page owing this debt.
  function allowInlineScripts(req, res, next) {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: https:",
        "connect-src 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
    next();
  }

  app.use('/public', express.static(publicDir));
  app.get('/book', (req, res) => res.sendFile(path.join(publicDir, 'book.html')));
  app.get('/rooms-admin', allowInlineScripts, (req, res) => res.sendFile(path.join(publicDir, 'admin_rooms.html')));

  if (require('fs').existsSync(dashboardDist)) {
    app.use(express.static(dashboardDist));
    // SPA fallback. Scoped to GET requests that are not API calls, so a
    // mistyped API path still returns a JSON 404 rather than HTML.
    app.get(/^\/(?!api\/).*/, (req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(path.join(dashboardDist, 'index.html'), (err) => err && next());
    });
  } else {
    logger.warn('Dashboard build not found — run `npm run build:dashboard`', { expected: dashboardDist });
  }

  // Must be last
  app.use(notFoundHandler);
  app.use(errorHandler);
}

// ─────────────────────────────────────────────────────────────
// SCHEDULED TASKS — run every 30 minutes
// ─────────────────────────────────────────────────────────────

function startScheduledTasks() {
  const INTERVAL       = 30 * 60 * 1000;      // 30 minutes
  const LEARNING_HOUR  = 2;                    // Run learning cycle at 2 AM hospital time
  let   lastLearningDay = -1;                  // Track which day we last ran learning

  async function runTasks() {
    if (!db) return;
    try {
      const {
        checkSLABreaches,
        checkUpcomingArrivals,
        checkSilentPatients,
      } = require('./notifications');

      // Settled rather than all-or-nothing: one failing check must not
      // prevent the others from running for the rest of the day.
      //
      // The outreach round replaces the old seven-day discharge job, which
      // only left admissions a reminder that a welfare email "should be
      // sent". After-care now writes to the patient itself, and passes
      // their reply to the doctors. It runs every 30 minutes, but the
      // daily limits and each recipient's own sending window decide
      // whether anything actually goes out.
      const [breaches, arrivals, silent] = await Promise.all([
        checkSLABreaches(db),
        checkUpcomingArrivals(db),
        checkSilentPatients(db),
        require('./outreach').runOutreachCycle(db),
      ]);
      if (breaches.length > 0) logger.warn('SLA breaches detected', { count: breaches.length });
      if (arrivals.length > 0) logger.info('Upcoming arrivals notified', { count: arrivals.length });
      if (silent && silent.length > 0) logger.info('Silent patients flagged', { count: silent.length });
      require('./monitoring/health').recordSchedulerRun();
    } catch (err) {
      logger.error('Scheduled task error', { error: err.message });
    }
  }

  async function runNightlyLearning() {
    if (!db) return;
    const now = new Date();
    const hour = now.getHours();
    const day  = now.getDate();

    // Run once per day at LEARNING_HOUR
    if (hour === LEARNING_HOUR && day !== lastLearningDay) {
      lastLearningDay = day;
      try {
        const { runLearningCycle } = require('./learning');
        await runLearningCycle(db, 'default');
        require('./monitoring/health').recordLearningRun();
      } catch (err) {
        logger.warn('Nightly learning cycle error', { error: err.message });
      }
    }
  }

  // Run once at startup (after short delay to let DB settle)
  setTimeout(runTasks, 10000);
  setInterval(runTasks, INTERVAL);

  // Learning cycle check runs every 30 min (executes once per day at 2 AM)
  setInterval(runNightlyLearning, INTERVAL);

  logger.info('Scheduled tasks started', { interval_minutes: 30, learning_hour: LEARNING_HOUR });
}

// ─────────────────────────────────────────────────────────────
// GRACEFUL SHUTDOWN
// ─────────────────────────────────────────────────────────────

function setupGracefulShutdown(server) {
  const shutdown = async (signal) => {
    logger.info(`${signal} received — shutting down gracefully`);
    server.close(async () => {
      if (db) {
        await db.end();
        logger.info('Database pool closed');
      }
      logger.info('Server shut down cleanly');
      process.exit(0);
    });

    // Force shutdown after 10s
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: err.message, stack: err.stack });
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { reason: String(reason) });
  });
}

// ─────────────────────────────────────────────────────────────
// BOOT
// ─────────────────────────────────────────────────────────────

async function start() {
  printStartupReport();

  // Refuse to start with an insecure configuration. In production this
  // exits the process; in development it prints a loud warning.
  validateConfigOrExit();

  await connectDB();

  // Production must never serve patients from in-memory fixtures.
  if (!db && config.app.env === 'production') {
    logger.error('Database unreachable in production — refusing to start in MOCK MODE');
    process.exit(1);
  }
  mountRoutes();
  startScheduledTasks();

  // Initialise Phase 2 memory engine (syncs KB embeddings into DB)
  if (db) {
    const { initMemory } = require('./memory');
    initMemory(db, 'default').catch(err => {
      logger.warn('Memory engine init warning', { error: err.message });
    });
  }

  const server = app.listen(config.app.port, () => {
    const base = `http://localhost:${config.app.port}`;
    logger.info(`${BRAND.name} v${BRAND.version} started`, {
      port: config.app.port,
      env: config.app.env,
      mode: db ? 'live' : (config.app.demo_mode ? 'demo' : 'mock'),
      hospital: config.hospital.name,
      api_prefix: `/api/${config.app.api_version}`,
    });
    if (!db) {
      logger.info('Demo endpoints ready', {
        staff_console: base + '/',
        patient_booking: base + '/book',
        api_health: base + `/api/${config.app.api_version}/health`,
        sign_in_as: config.auth.mock_admin_email,
      });
    }
  });

  // ── Phase 8: Real-Time WebSocket server ─────────────────────
  // const { createWebSocketServer } = require('./dashboard/websocket');
  // createWebSocketServer(server);

  setupGracefulShutdown(server);
}

start();
