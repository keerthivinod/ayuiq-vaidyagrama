/**
 * AyuIQ — Self-Serve Onboarding Wizard API
 *
 * Guides a new hospital admin through setting up their account
 * end-to-end without needing to contact AyuIQ support.
 *
 * Steps (in order):
 *   1. create_account     — register hospital + admin user
 *   2. verify_email       — email OTP verification
 *   3. hospital_profile   — name, timezone, country, website
 *   4. connect_whatsapp   — paste WhatsApp token + phone number ID
 *   5. upload_knowledge   — upload hospital FAQ / knowledge base JSON
 *   6. invite_team        — optional: invite coordinator / doctor
 *   7. test_message       — send a test message through the system
 *   8. go_live            — enable the agent (sets is_active = TRUE)
 *
 * GET  /onboarding/steps            — list all steps + current state
 * POST /onboarding/start            — begin onboarding (create trial tenant)
 * POST /onboarding/verify-email     — verify OTP
 * PATCH /onboarding/steps/:step     — complete a step (pass step data)
 * POST /onboarding/test-message     — run a live AI test message
 * POST /onboarding/go-live          — finalise and activate
 *
 * All routes after /start require ?token=<onboarding_token>
 */

const express   = require('express');
const rateLimit = require('express-rate-limit');
const router    = express.Router();
const crypto    = require('crypto');

// ─────────────────────────────────────────────────────────────
// ABUSE LIMITS
//
// These routes authenticate with an onboarding_token rather than a JWT,
// and /start is open by design (it is the signup entry point). Without
// limits, /start allows unbounded tenant creation and /test-message
// allows an anonymous caller to burn the hospital's LLM budget.
// ─────────────────────────────────────────────────────────────

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,                       // 5 new tenant signups per IP per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many signup attempts. Please try again later.' },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,                      // brute-forcing a 6-digit OTP needs far more
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Please wait 15 minutes.' },
});

const aiTestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,                      // each call is a paid LLM generation
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Test message limit reached. Please try again later.' },
});

const { logger } = require('../utils/logger');
const { config } = require('../config');

// ─────────────────────────────────────────────────────────────
// ONBOARDING STEPS DEFINITION
// ─────────────────────────────────────────────────────────────

const STEPS = [
  {
    id:          'create_account',
    label:       'Create your account',
    description: 'Register your hospital and create your admin login.',
    required:    true,
  },
  {
    id:          'verify_email',
    label:       'Verify your email',
    description: 'Enter the 6-digit code sent to your email address.',
    required:    true,
  },
  {
    id:          'hospital_profile',
    label:       'Set up hospital profile',
    description: 'Add your hospital name, location, and treatment specialities.',
    required:    true,
    fields: ['hospital_name', 'timezone', 'country', 'website', 'contact_phone', 'specialities'],
  },
  {
    id:          'connect_whatsapp',
    label:       'Connect WhatsApp Business',
    description: 'Paste your WhatsApp Cloud API credentials to start receiving messages.',
    required:    false,
    fields: ['phone_number_id', 'access_token', 'verify_token'],
  },
  {
    id:          'upload_knowledge',
    label:       'Upload knowledge base',
    description: 'Upload your treatment descriptions, FAQs, and pricing so the AI can answer patient queries.',
    required:    false,
    fields: ['knowledge_base_json'],
  },
  {
    id:          'invite_team',
    label:       'Invite team members',
    description: 'Add coordinators and doctors who will review AI suggestions.',
    required:    false,
    fields: ['invites'],  // array of { email, name, role }
  },
  {
    id:          'test_message',
    label:       'Send a test message',
    description: 'Try the AI with a real patient-like question and see the response.',
    required:    false,
    fields: ['test_message'],
  },
  {
    id:          'go_live',
    label:       'Go live',
    description: 'Activate your AyuIQ agent and start handling real inquiries.',
    required:    true,
  },
];

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function generateToken()  { return crypto.randomBytes(32).toString('hex'); }
function generateOTP()    { return String(Math.floor(100000 + Math.random() * 900000)); }
function slugify(name)    { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 30); }

async function getOnboardingState(db, tenantId) {
  if (!db) return {};
  const r = await db.query(`
    SELECT step, completed_at FROM onboarding_steps
    WHERE tenant_id = $1 ORDER BY id
  `, [tenantId]);
  const state = {};
  for (const row of r.rows) {
    state[row.step] = { completed: !!row.completed_at, completed_at: row.completed_at };
  }
  return state;
}

async function completeStep(db, tenantId, step) {
  if (!db) return;
  await db.query(`
    INSERT INTO onboarding_steps (tenant_id, step, label, completed_at)
    VALUES ($1, $2, $3, NOW())
    ON CONFLICT (tenant_id, step)
    DO UPDATE SET completed_at = NOW()
  `, [tenantId, step, STEPS.find(s => s.id === step)?.label || step]);
}

async function sendOTPEmail(email, otp) {
  // In production this sends via configured SMTP / SendGrid
  // For demo/dev: just log it
  logger.info('ONBOARDING OTP', { email, otp: `[${otp}]` });
  if (!config.email.smtp_host && !config.email.sendgrid_api_key) {
    return; // no email configured — OTP logged above
  }
  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      host: config.email.smtp_host,
      port: config.email.smtp_port || 587,
      auth: { user: config.email.smtp_user, pass: config.email.smtp_pass },
    });
    await transporter.sendMail({
      from:    config.email.from_address || 'noreply@ayuiq.com',
      to:      email,
      subject: 'Your AyuIQ verification code',
      text:    `Your verification code is: ${otp}\n\nThis code expires in 15 minutes.`,
      html:    `<p>Your AyuIQ verification code is: <strong style="font-size:24px">${otp}</strong></p><p>This code expires in 15 minutes.</p>`,
    });
  } catch (err) {
    logger.warn('OTP email failed', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────────────────────

module.exports = function(db) {

  // GET /onboarding/steps — list all steps
  router.get('/steps', async (req, res) => {
    const { token } = req.query;
    if (!token || !db) {
      return res.json({ steps: STEPS.map(s => ({ ...s, state: 'pending' })) });
    }

    const tenantRow = await db.query(
      `SELECT id FROM tenants WHERE onboarding_token = $1`, [token]
    ).catch(() => ({ rows: [] }));

    if (!tenantRow.rows.length) {
      return res.status(401).json({ error: 'Invalid onboarding token' });
    }

    const tenantId = tenantRow.rows[0].id;
    const state    = await getOnboardingState(db, tenantId);

    const steps = STEPS.map(s => ({
      ...s,
      state:        state[s.id]?.completed ? 'completed' : 'pending',
      completed_at: state[s.id]?.completed_at || null,
    }));

    const totalRequired  = STEPS.filter(s => s.required).length;
    const doneRequired   = STEPS.filter(s => s.required && state[s.id]?.completed).length;
    const totalOptional  = STEPS.filter(s => !s.required).length;
    const doneOptional   = STEPS.filter(s => !s.required && state[s.id]?.completed).length;
    const progressPct    = Math.round(((doneRequired + doneOptional) / STEPS.length) * 100);

    res.json({ steps, progress_pct: progressPct, required_done: doneRequired === totalRequired,
               total_required: totalRequired, total_optional: totalOptional,
               done_optional: doneOptional });
  });

  // POST /onboarding/start — step 1: create trial account
  router.post('/start', signupLimiter, async (req, res) => {
    const { hospital_name, admin_email, admin_name, country, plan = 'starter' } = req.body;

    if (!hospital_name || !admin_email || !admin_name) {
      return res.status(400).json({ error: 'hospital_name, admin_email, and admin_name are required' });
    }

    if (!db) {
      // Mock mode response for demos
      return res.json({
        success:           true,
        onboarding_token:  'demo-token-' + generateToken().slice(0, 8),
        tenant_id:         'demo-' + generateToken().slice(0, 6),
        next_step:         'verify_email',
        message:           'Trial account created (mock mode — no DB). Verification code: 123456',
      });
    }

    try {
      const tenantId       = 'tn_' + generateToken().slice(0, 12);
      const slug           = slugify(hospital_name);
      const onboardToken   = generateToken();
      const otp            = generateOTP();
      const otpExpiry      = new Date(Date.now() + 15 * 60 * 1000); // 15 min

      // Create tenant
      await db.query(`
        INSERT INTO tenants (id, name, slug, plan, billing_email, country, onboarding_token)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `, [tenantId, hospital_name, slug, plan, admin_email, country, onboardToken]);

      // Create admin user (unverified)
      const bcrypt = require('bcryptjs');
      const tempHash = await bcrypt.hash(generateToken(), 10); // random temp password
      await db.query(`
        INSERT INTO users (tenant_id, email, name, role, password_hash, is_active)
        VALUES ($1,$2,$3,'admin',$4,FALSE)
        ON CONFLICT (email) DO NOTHING
      `, [tenantId, admin_email, admin_name, tempHash]);

      // Store OTP in onboarding_steps as metadata
      await db.query(`
        INSERT INTO onboarding_steps (tenant_id, step, label, metadata)
        VALUES ($1,'email_otp','Email OTP', $2::jsonb)
        ON CONFLICT (tenant_id, step) DO UPDATE SET metadata = EXCLUDED.metadata
      `, [tenantId, JSON.stringify({ otp, expiry: otpExpiry.toISOString() })]);

      // Insert initial onboarding steps
      for (const s of STEPS) {
        await db.query(`
          INSERT INTO onboarding_steps (tenant_id, step, label)
          VALUES ($1,$2,$3)
          ON CONFLICT (tenant_id, step) DO NOTHING
        `, [tenantId, s.id, s.label]);
      }

      await completeStep(db, tenantId, 'create_account');
      await sendOTPEmail(admin_email, otp);

      logger.info('Onboarding started', { tenant_id: tenantId, email: admin_email });

      res.json({
        success:          true,
        onboarding_token: onboardToken,
        tenant_id:        tenantId,
        next_step:        'verify_email',
        message:          'Account created. Check your email for the verification code.',
      });
    } catch (err) {
      if (err.message?.includes('unique') || err.code === '23505') {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      logger.error('Onboarding start error', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // POST /onboarding/verify-email
  router.post('/verify-email', otpLimiter, async (req, res) => {
    const { token, otp } = req.body;
    if (!token || !otp) return res.status(400).json({ error: 'token and otp required' });
    if (!db) return res.json({ success: true, next_step: 'hospital_profile' });

    try {
      const tenantRow = await db.query(
        `SELECT id FROM tenants WHERE onboarding_token = $1`, [token]
      );
      if (!tenantRow.rows.length) return res.status(401).json({ error: 'Invalid token' });

      const tenantId = tenantRow.rows[0].id;

      const otpRow = await db.query(`
        SELECT metadata FROM onboarding_steps
        WHERE tenant_id = $1 AND step = 'email_otp'
      `, [tenantId]);

      if (!otpRow.rows.length) return res.status(400).json({ error: 'No OTP found' });

      const meta   = otpRow.rows[0].metadata || {};
      const expiry = new Date(meta.expiry);

      if (meta.otp !== otp)              return res.status(400).json({ error: 'Invalid OTP' });
      if (new Date() > expiry)           return res.status(400).json({ error: 'OTP expired. Request a new one.' });

      // Activate user
      await db.query(`
        UPDATE users SET is_active = TRUE WHERE tenant_id = $1
      `, [tenantId]);

      await completeStep(db, tenantId, 'verify_email');

      res.json({ success: true, next_step: 'hospital_profile' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // PATCH /onboarding/steps/:step — complete any step
  router.patch('/steps/:step', async (req, res) => {
    const { token } = req.query;
    const { step }  = req.params;
    const data      = req.body;

    const validStep = STEPS.find(s => s.id === step);
    if (!validStep) return res.status(400).json({ error: 'Invalid step' });

    if (!db) return res.json({ success: true, step, next_step: getNextStep(step) });

    try {
      const tenantRow = await db.query(
        `SELECT id FROM tenants WHERE onboarding_token = $1`, [token]
      );
      if (!tenantRow.rows.length) return res.status(401).json({ error: 'Invalid token' });

      const tenantId = tenantRow.rows[0].id;

      // Handle step-specific logic
      switch (step) {

        case 'hospital_profile': {
          const { hospital_name, timezone, country, website, contact_phone } = data;
          await db.query(`
            UPDATE tenants SET
              name = COALESCE($2, name),
              timezone = COALESCE($3, timezone),
              country = COALESCE($4, country),
              website = COALESCE($5, website),
              contact_phone = COALESCE($6, contact_phone)
            WHERE id = $1
          `, [tenantId, hospital_name, timezone, country, website, contact_phone]);
          break;
        }

        case 'connect_whatsapp': {
          const { phone_number_id, access_token, verify_token } = data;
          if (!phone_number_id || !access_token) {
            return res.status(400).json({ error: 'phone_number_id and access_token required' });
          }
          // Store in tenant config (in production: store in secrets manager)
          await db.query(`
            UPDATE tenants SET
              whatsapp_phone_number_id = $2,
              whatsapp_access_token    = $3,
              whatsapp_verify_token    = $4
            WHERE id = $1
          `, [tenantId, phone_number_id, access_token, verify_token]);
          break;
        }

        case 'upload_knowledge': {
          const { knowledge_base_json } = data;
          if (!knowledge_base_json) return res.status(400).json({ error: 'knowledge_base_json required' });

          // Validate JSON
          let kb;
          try { kb = typeof knowledge_base_json === 'string' ? JSON.parse(knowledge_base_json) : knowledge_base_json; }
          catch { return res.status(400).json({ error: 'knowledge_base_json is not valid JSON' }); }

          // Trigger KB sync (async)
          if (typeof kb === 'object') {
            const { syncKnowledgeBase } = require('../memory/rag');
            syncKnowledgeBase(db, tenantId, kb).catch(err =>
              logger.warn('KB sync error', { tenant_id: tenantId, error: err.message })
            );
          }
          break;
        }

        case 'invite_team': {
          const { invites = [] } = data; // [{ email, name, role }]
          for (const invite of invites.slice(0, 10)) {
            if (!invite.email || !invite.role) continue;
            const inviteToken = generateToken();
            await db.query(`
              INSERT INTO tenant_invitations (tenant_id, email, role, token, invited_by)
              VALUES ($1,$2,$3,$4,(SELECT id FROM users WHERE tenant_id = $1 AND role = 'admin' LIMIT 1))
              ON CONFLICT (tenant_id, email) DO UPDATE SET token = EXCLUDED.token
            `, [tenantId, invite.email, invite.role, inviteToken]);
          }
          break;
        }

        default:
          break;
      }

      await completeStep(db, tenantId, step);
      const nextStep = getNextStep(step);

      logger.info('Onboarding step completed', { tenant_id: tenantId, step });
      res.json({ success: true, step, next_step: nextStep });

    } catch (err) {
      logger.error('Onboarding step error', { step, error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // POST /onboarding/test-message — try the AI
  router.post('/test-message', aiTestLimiter, async (req, res) => {
    const { token, message = 'I am interested in Panchakarma treatment. What are your programs?' } = req.body;

    if (!db) {
      return res.json({
        success:    true,
        test_reply: 'Thank you for your interest in Panchakarma! We offer 7, 14 and 21-day programs. Our senior vaidya will prepare a personalised recommendation based on your health needs. Could you share your primary health concern?',
        confidence: 88,
        tier:       'suggest',
        note:       'Mock mode — no DB',
      });
    }

    try {
      const tenantRow = await db.query(
        `SELECT id FROM tenants WHERE onboarding_token = $1`, [token]
      );
      if (!tenantRow.rows.length) return res.status(401).json({ error: 'Invalid token' });

      const tenantId = tenantRow.rows[0].id;
      const { generateDraftResponse } = require('../ai_engine');
      const kb = {};

      const result = await generateDraftResponse(db, null, message, kb, {
        tenantId,
        channel:      'website',
        isNewPatient: true,
      });

      const content  = result?.content || result;
      const autonomy = result?.autonomy;

      await completeStep(db, tenantId, 'test_message');

      res.json({
        success:    true,
        test_reply: typeof content === 'string' ? content : content?.ai_generated_content,
        confidence: autonomy?.confidence,
        tier:       autonomy?.tier || 'suggest',
        next_step:  'go_live',
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /onboarding/go-live — activate the tenant
  router.post('/go-live', async (req, res) => {
    const { token } = req.body;
    if (!db) return res.json({ success: true, message: 'Agent activated (mock mode)' });

    try {
      const tenantRow = await db.query(
        `SELECT id FROM tenants WHERE onboarding_token = $1`, [token]
      );
      if (!tenantRow.rows.length) return res.status(401).json({ error: 'Invalid token' });

      const tenantId = tenantRow.rows[0].id;

      // Check required steps are done
      const state = await getOnboardingState(db, tenantId);
      const missingRequired = STEPS.filter(s => s.required && !state[s.id]?.completed);
      if (missingRequired.length > 0) {
        return res.status(400).json({
          error:           'Please complete required steps first',
          missing_steps:   missingRequired.map(s => s.id),
        });
      }

      // Mark onboarding complete
      await db.query(`
        UPDATE tenants SET onboarding_done = TRUE WHERE id = $1
      `, [tenantId]);

      await completeStep(db, tenantId, 'go_live');

      logger.info('Tenant went live', { tenant_id: tenantId });

      res.json({
        success:  true,
        message:  'Your AyuIQ agent is now live! Patients can start messaging you.',
        tenant_id: tenantId,
        dashboard: `/dashboard?tenant=${tenantId}`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function getNextStep(currentStep) {
  const idx = STEPS.findIndex(s => s.id === currentStep);
  return idx >= 0 && idx < STEPS.length - 1 ? STEPS[idx + 1].id : null;
}
