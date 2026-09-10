/**
 * AyuIQ — Centralized Configuration & Credential Manager
 *
 * ALL credentials and settings flow through this single module.
 * Each section is clearly documented for client handover.
 *
 * HOW TO CONFIGURE FOR A CLIENT:
 *   1. Copy .env.example to .env
 *   2. Fill in each section with the client's credentials
 *   3. Run: node scripts/setup.js --validate
 *   4. Start: npm start
 *
 * For cloud deployments: set these as environment variables
 * in GCP Cloud Run, AWS ECS, or your deployment platform.
 */

// Tests must never inherit a developer's local .env: doing so made
// results depend on whose machine they ran on, and caused a "no provider
// configured" test to reach the live API with a real key.
if (!process.env.AYUIQ_SKIP_DOTENV) {
  require('dotenv').config();
}

// ─────────────────────────────────────────────────────────────
// CREDENTIAL STATUS TRACKER
// Tells you exactly which keys are missing at startup
// ─────────────────────────────────────────────────────────────

const credentialStatus = {
  configured: [],
  missing: [],
  optional_missing: [],
};

// A value that is syntactically present but is obviously a template
// placeholder must be treated as ABSENT. Previously only the
// 'REPLACE_WITH_' prefix was detected, so the shipped .env values such as
// 'your_openai_key' were reported as configured and /health returned green
// while the feature was in fact dead.
const PLACEHOLDER_PATTERNS = [
  /^REPLACE_WITH_/i,
  /^your[_-]/i,
  /^<.*>$/,
  /^(changeme|change_me|placeholder|todo|tbd|xxx+|example|dummy|test_key)$/i,
  /^(sk-)?your/i,
];

function isPlaceholder(val) {
  if (!val) return true;
  const v = String(val).trim();
  if (v.length === 0) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(v));
}

function required(key, description) {
  const val = process.env[key];
  if (isPlaceholder(val)) {
    credentialStatus.missing.push({ key, description });
    return null;
  }
  credentialStatus.configured.push(key);
  return val;
}

function optional(key, defaultVal = null, description = '') {
  const val = process.env[key];
  if (isPlaceholder(val)) {
    if (description) credentialStatus.optional_missing.push({ key, description });
    return defaultVal;
  }
  return val;
}

// ─────────────────────────────────────────────────────────────
// AI PROVIDER RESOLUTION
//
// Produces a normalised block so that no downstream module has to know
// which vendor is in play:
//
//   chat_provider / chat_api_key / chat_base_url / models.*
//   embedding_provider / embedding_api_key / embedding_base_url
//
// Model ids differ per gateway (OpenAI wants 'gpt-4o', OpenRouter wants
// 'openai/gpt-4o'), so defaults are chosen per provider and every one of
// them stays overridable by environment variable.
// ─────────────────────────────────────────────────────────────

const PROVIDER_DEFAULTS = {
  openrouter: {
    base_url: 'https://openrouter.ai/api/v1',
    // Tier rationale (all verified live against the OpenRouter catalogue):
    //   primary — patient-facing clinical-adjacent copy. Instruction
    //             adherence and refusal behaviour matter more than latency,
    //             because these messages are read by unwell people.
    //   fast    — sentiment / language / intent on every inbound message.
    //             Sub-second and roughly an order of magnitude cheaper.
    //   brain   — multi-turn tool loop over 10 SQL tools; tool-call accuracy
    //             is the binding constraint.
    //   vision  — medical report extraction; accuracy over cost.
    models: {
      primary: 'anthropic/claude-sonnet-5',
      fast:    'anthropic/claude-haiku-4.5',
      brain:   'anthropic/claude-sonnet-5',
      vision:  'anthropic/claude-sonnet-5',
    },
  },
  openai: {
    base_url: 'https://api.openai.com/v1',
    models: {
      primary: 'gpt-4o',
      fast:    'gpt-4o-mini',
      brain:   'gpt-4o',
      vision:  'gpt-4o',
    },
  },
};

function buildAIConfig() {
  const openrouterKey = optional('OPENROUTER_API_KEY', null, 'OpenRouter API key (openrouter.ai/keys)');
  const openaiKey     = optional('OPENAI_API_KEY', null, 'OpenAI API key (platform.openai.com)');
  const geminiKey     = optional('GEMINI_API_KEY', null, 'Google Gemini API key (aistudio.google.com)');
  const anthropicKey  = optional('ANTHROPIC_API_KEY', null, 'Anthropic API key (console.anthropic.com)');

  // Explicit AI_PROVIDER wins; otherwise infer from whichever key exists.
  let provider = (optional('AI_PROVIDER', '') || '').toLowerCase();
  if (!provider || !['openrouter', 'openai', 'gemini'].includes(provider)) {
    if (openrouterKey)   provider = 'openrouter';
    else if (openaiKey)  provider = 'openai';
    else if (geminiKey)  provider = 'gemini';
    else                 provider = 'none';
  }

  // If the chosen provider has no usable key, fall back to one that does
  // rather than silently producing template replies in production.
  const keyFor = { openrouter: openrouterKey, openai: openaiKey, gemini: geminiKey };
  if (provider !== 'none' && !keyFor[provider]) {
    const alternative = ['openrouter', 'openai', 'gemini'].find((p) => keyFor[p]);
    provider = alternative || 'none';
  }

  const defaults = PROVIDER_DEFAULTS[provider] || PROVIDER_DEFAULTS.openai;

  const chatApiKey = provider === 'gemini' ? null : (keyFor[provider] || null);
  const chatBaseUrl = optional('AI_BASE_URL', null) || defaults.base_url;

  // Embeddings: OpenRouter cannot serve them. Use a dedicated key when
  // supplied, else a direct OpenAI key when one happens to exist.
  const embeddingKey =
    optional('EMBEDDING_API_KEY', null, 'Embeddings key — enables semantic patient memory (OpenAI key; OpenRouter cannot serve /embeddings)')
    || (provider === 'openai' ? openaiKey : null)
    || (openaiKey && !openrouterKey ? openaiKey : null);

  return {
    // ── Normalised chat surface (read by utils/llm_client.js) ──
    chat_provider: provider,
    chat_api_key:  chatApiKey,
    chat_base_url: chatBaseUrl,

    models: {
      primary: optional('AI_MODEL_PRIMARY', null) || optional('AI_MODEL', null) || defaults.models.primary,
      fast:    optional('AI_MODEL_FAST',    null) || defaults.models.fast,
      brain:   optional('AI_MODEL_BRAIN',   null) || defaults.models.brain,
      vision:  optional('AI_MODEL_VISION',  null) || defaults.models.vision,
    },

    // ── Speech-to-text (inbound voice calls) ───────────────────
    // Like embeddings, OpenRouter does not proxy /audio/transcriptions.
    // Falls back to a direct OpenAI key when one is available; when absent,
    // channels/voice.js records the call and escalates to a human instead
    // of dropping the enquiry.
    transcription_api_key:
      optional('TRANSCRIPTION_API_KEY', null, 'Speech-to-text key for inbound voice calls (OpenAI Whisper)')
      || embeddingKey,
    transcription_base_url: optional('TRANSCRIPTION_BASE_URL', 'https://api.openai.com/v1'),
    transcription_model:    optional('TRANSCRIPTION_MODEL', 'whisper-1'),

    // ── Normalised embedding surface ───────────────────────────
    embedding_provider: embeddingKey ? optional('EMBEDDING_PROVIDER', 'openai') : 'none',
    embedding_api_key:  embeddingKey,
    embedding_base_url: optional('EMBEDDING_BASE_URL', 'https://api.openai.com/v1'),
    embedding_model:    optional('EMBEDDING_MODEL', 'text-embedding-3-small'),
    embedding_dims:     parseInt(optional('EMBEDDING_DIMS', '1536')),

    // ── Raw vendor keys (still used by the Gemini path) ────────
    provider,
    openrouter_api_key: openrouterKey,
    openai_api_key:     openaiKey,
    gemini_api_key:     geminiKey,
    gemini_model:       optional('GEMINI_MODEL', 'gemini-2.0-flash'),
    anthropic_api_key:  anthropicKey,

    // ── Generation parameters ──────────────────────────────────
    temperature:        parseFloat(optional('AI_TEMPERATURE', '0.7')),
    max_tokens:         parseInt(optional('AI_MAX_TOKENS', '1000')),
    request_timeout_ms: parseInt(optional('AI_REQUEST_TIMEOUT_MS', '60000')),

    // Template fallback keeps patients from getting silence when the LLM is
    // down. It must never be relied on as the normal path — /health/deep
    // reports it as degraded.
    fallback_enabled:   optional('AI_FALLBACK_ENABLED', 'true') === 'true',
  };
}

// ─────────────────────────────────────────────────────────────
// CONFIGURATION SECTIONS
// ─────────────────────────────────────────────────────────────

const config = {

  // ── APP ─────────────────────────────────────────────────────
  app: {
    env: optional('NODE_ENV', 'development'),
    port: parseInt(optional('PORT', '3000')),
    api_version: 'v1',
    url: optional('APP_URL', 'http://localhost:3000'),
    dashboard_url: optional('DASHBOARD_URL', 'http://localhost:5173'),

    // Serves the in-memory demo dataset instead of connecting to
    // PostgreSQL. Explicit rather than inferred from a failed connection,
    // so nobody can drift into it by accident. Refused in production:
    // see validateConfigOrExit().
    demo_mode: optional('DEMO_MODE', 'false') === 'true',
  },

  // ── HOSPITAL IDENTITY (Client fills this in) ────────────────
  // Every field here becomes part of all patient communications.
  hospital: {
    name: optional('HOSPITAL_NAME', 'Hospital', 'Hospital display name'),
    tagline: optional('HOSPITAL_TAGLINE', ''),
    website: optional('HOSPITAL_WEBSITE', '', 'Hospital website URL'),
    email_from: optional('EMAIL_FROM', 'admissions@hospital.com', 'Outbound email address'),
    email_from_name: optional('EMAIL_FROM_NAME', 'Admissions Team', 'Outbound email sender name'),
    phone_primary: optional('HOSPITAL_PHONE_PRIMARY', '', 'Primary contact phone'),
    phone_tollfree: optional('HOSPITAL_PHONE_TOLLFREE', '', 'Toll-free number'),
    address: optional('HOSPITAL_ADDRESS', ''),
    timezone: optional('HOSPITAL_TIMEZONE', 'Asia/Kolkata'),
    country: optional('HOSPITAL_COUNTRY', 'India'),
    currency: optional('DEFAULT_CURRENCY', 'INR'),
    logo_url: optional('HOSPITAL_LOGO_URL', ''),
    brand_color: optional('HOSPITAL_BRAND_COLOR', '#2D6A4F'),
  },

  // ── DATABASE ─────────────────────────────────────────────────
  // Required for live mode. Without this, server runs in mock mode.
  database: {
    url: optional('DATABASE_URL', null, 'PostgreSQL connection string (required for live mode)'),
    pool_min: parseInt(optional('DB_POOL_MIN', '2')),
    pool_max: parseInt(optional('DB_POOL_MAX', '10')),
    ssl: optional('DB_SSL', 'false') === 'true',
  },

  // ── JWT / AUTH ───────────────────────────────────────────────
  // Generate a strong secret: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
  auth: {
    jwt_secret: optional('JWT_SECRET', null, 'JWT signing secret (run: node scripts/setup.js --generate-secret)'),
    jwt_expires_in: optional('JWT_EXPIRES_IN', '15m'),
    refresh_secret: optional('JWT_REFRESH_SECRET', null, 'JWT refresh token secret'),
    refresh_expires_in: optional('JWT_REFRESH_EXPIRES_IN', '7d'),
    // Mock-mode admin credentials (only used when DATABASE_URL is not set)
    mock_admin_email:    optional('MOCK_ADMIN_EMAIL',    'admin@ayuiq.ai'),
    mock_admin_password: optional('MOCK_ADMIN_PASSWORD', null, 'Password for mock admin login (no-DB mode)'),
  },

  // ── AI / LLM ─────────────────────────────────────────────────
  // Chat and embeddings are configured INDEPENDENTLY because they are not
  // always served by the same vendor. In particular OpenRouter — an
  // OpenAI-compatible gateway — does not expose the /embeddings endpoint.
  //
  //   AI_PROVIDER=openrouter  -> chat via OpenRouter, embeddings need own key
  //   AI_PROVIDER=openai      -> chat + embeddings via OpenAI
  //   AI_PROVIDER=gemini      -> chat via Google, embeddings need own key
  //
  // Every call in the system routes through utils/llm_client.js, which reads
  // the resolved values below. No module should talk to a vendor URL directly.
  ai: buildAIConfig(),

  // ── WHATSAPP BUSINESS API ────────────────────────────────────
  // From Meta Business Manager → WhatsApp → API Setup
  whatsapp: {
    enabled: optional('WHATSAPP_ENABLED', 'false') === 'true',
    api_url: optional('WHATSAPP_API_URL', 'https://graph.facebook.com/v18.0'),
    phone_number_id: optional('WHATSAPP_PHONE_NUMBER_ID', null, 'WhatsApp Business phone number ID'),
    access_token: optional('WHATSAPP_ACCESS_TOKEN', null, 'WhatsApp permanent access token'),
    verify_token: optional('WHATSAPP_VERIFY_TOKEN', null, 'WhatsApp webhook verification token'),
    // Meta app secret. Used to verify the X-Hub-Signature-256 HMAC on every
    // inbound webhook. Without it anyone who learns the webhook URL can
    // inject fabricated patient messages into the case system.
    app_secret: optional('WHATSAPP_APP_SECRET', null, 'Meta app secret — verifies inbound webhook signatures'),
    business_account_id: optional('WHATSAPP_BUSINESS_ACCOUNT_ID', null),
  },

  // ── EMAIL (GMAIL / SMTP) ─────────────────────────────────────
  // Gmail: Enable API at console.cloud.google.com → Gmail API
  // Get OAuth credentials and run: node scripts/setup.js --gmail-auth
  email: {
    provider: optional('EMAIL_PROVIDER', 'smtp'),            // 'gmail' or 'smtp'
    // Gmail OAuth2
    gmail_client_id: optional('GMAIL_CLIENT_ID', null, 'Gmail OAuth2 Client ID'),
    gmail_client_secret: optional('GMAIL_CLIENT_SECRET', null, 'Gmail OAuth2 Client Secret'),
    gmail_refresh_token: optional('GMAIL_REFRESH_TOKEN', null, 'Gmail OAuth2 Refresh Token'),
    // SMTP fallback
    smtp_host: optional('SMTP_HOST', null, 'SMTP server hostname'),
    smtp_port: parseInt(optional('SMTP_PORT', '587')),
    smtp_user: optional('SMTP_USER', null, 'SMTP username'),
    smtp_pass: optional('SMTP_PASS', null, 'SMTP password'),
    smtp_secure: optional('SMTP_SECURE', 'false') === 'true',
  },

  // ── BOOKING SYSTEM (CHECKFRONT) ──────────────────────────────
  // From Checkfront → Manage → API → Add Application
  checkfront: {
    enabled: optional('CHECKFRONT_ENABLED', 'false') === 'true',
    api_key: optional('CHECKFRONT_API_KEY', null, 'Checkfront API key'),
    api_secret: optional('CHECKFRONT_API_SECRET', null, 'Checkfront API secret'),
    host: optional('CHECKFRONT_HOST', null, 'Checkfront host URL (e.g. https://yourhospital.checkfront.com)'),
  },

  // ── PAYMENT GATEWAYS ─────────────────────────────────────────
  payment: {
    // PayPal — for international patients
    paypal: {
      enabled: optional('PAYPAL_ENABLED', 'false') === 'true',
      client_id: optional('PAYPAL_CLIENT_ID', null, 'PayPal client ID (developer.paypal.com)'),
      client_secret: optional('PAYPAL_CLIENT_SECRET', null, 'PayPal client secret'),
      mode: optional('PAYPAL_MODE', 'sandbox'),               // 'sandbox' or 'live'
    },
    // Razorpay — for Indian hospitals
    razorpay: {
      enabled: optional('RAZORPAY_ENABLED', 'false') === 'true',
      key_id: optional('RAZORPAY_KEY_ID', null, 'Razorpay Key ID (dashboard.razorpay.com)'),
      key_secret: optional('RAZORPAY_KEY_SECRET', null, 'Razorpay Key Secret'),
    },
    // Stripe — international alternative
    stripe: {
      enabled: optional('STRIPE_ENABLED', 'false') === 'true',
      secret_key: optional('STRIPE_SECRET_KEY', null, 'Stripe secret key (dashboard.stripe.com)'),
      webhook_secret: optional('STRIPE_WEBHOOK_SECRET', null, 'Stripe webhook signing secret'),
    },
  },

  // ── VOICE / TELEPHONY (EXOTEL) ───────────────────────────────
  voice: {
    enabled: optional('VOICE_ENABLED', 'false') === 'true',
    provider: optional('VOICE_PROVIDER', 'exotel'),
    exotel_sid: optional('EXOTEL_SID', null, 'Exotel account SID'),
    exotel_api_key: optional('EXOTEL_API_KEY', null, 'Exotel API key'),
    exotel_api_token: optional('EXOTEL_API_TOKEN', null, 'Exotel API token'),
    exotel_virtual_number: optional('EXOTEL_VIRTUAL_NUMBER', null, 'Exotel virtual number'),
    tollfree_number: optional('EXOTEL_TOLL_FREE', null, 'Exotel toll-free number'),
  },

  // ── SMS (TWILIO) ─────────────────────────────────────────────
  sms: {
    enabled: optional('SMS_ENABLED', 'false') === 'true',
    provider: optional('SMS_PROVIDER', 'twilio'),                // 'twilio' | 'exotel'
    twilio_account_sid: optional('TWILIO_ACCOUNT_SID', null, 'Twilio account SID (twilio.com/console)'),
    twilio_auth_token: optional('TWILIO_AUTH_TOKEN', null, 'Twilio auth token'),
    twilio_from_number: optional('TWILIO_FROM_NUMBER', null, 'Twilio sender number'),
  },

  // ── INSTAGRAM DM ─────────────────────────────────────────────
  // From Meta Business Manager → Instagram → Messaging API
  instagram: {
    enabled: optional('INSTAGRAM_ENABLED', 'false') === 'true',
    page_access_token: optional('INSTAGRAM_PAGE_ACCESS_TOKEN', null, 'Instagram Page Access Token'),
    app_secret: optional('INSTAGRAM_APP_SECRET', null, 'Meta app secret (for webhook signature)'),
    verify_token: optional('INSTAGRAM_VERIFY_TOKEN', null, 'Webhook verification token'),
  },

  // ── CALENDAR (GOOGLE) ────────────────────────────────────────
  // For consultation scheduling. Same OAuth project as Gmail.
  calendar: {
    enabled: optional('CALENDAR_ENABLED', 'false') === 'true',
    client_id: optional('GOOGLE_CLIENT_ID', null, 'Google OAuth2 Client ID'),
    client_secret: optional('GOOGLE_CLIENT_SECRET', null, 'Google OAuth2 Client Secret'),
    refresh_token: optional('GOOGLE_REFRESH_TOKEN', null, 'Google OAuth2 Refresh Token'),
    calendar_id: optional('GOOGLE_CALENDAR_ID', 'primary', 'Google Calendar ID for consultations'),
  },

  // ── VIDEO CONFERENCING ───────────────────────────────────────
  zoom: {
    enabled: optional('ZOOM_ENABLED', 'false') === 'true',
    account_id: optional('ZOOM_ACCOUNT_ID', null, 'Zoom account ID'),
    client_id: optional('ZOOM_CLIENT_ID', null, 'Zoom OAuth app client ID (marketplace.zoom.us)'),
    client_secret: optional('ZOOM_CLIENT_SECRET', null, 'Zoom OAuth app client secret'),
  },

  // ── N8N AUTOMATION ───────────────────────────────────────────
  n8n: {
    webhook_base_url: optional('N8N_WEBHOOK_BASE_URL', 'http://localhost:5678'),
    api_key: optional('N8N_API_KEY', null, 'n8n API key for triggering workflows'),
  },

  // ── REDIS (Session / Short-term Memory) ─────────────────────
  // If not configured, session memory uses PostgreSQL (slower)
  redis: {
    enabled: optional('REDIS_ENABLED', 'false') === 'true',
    url: optional('REDIS_URL', null, 'Redis connection URL (redis://host:port)'),
    ttl_seconds: parseInt(optional('REDIS_SESSION_TTL', '86400')),  // 24h default
  },

  // ── MONITORING ───────────────────────────────────────────────
  monitoring: {
    sentry_dsn: optional('SENTRY_DSN', null, 'Sentry DSN for error tracking (sentry.io)'),
    log_level: optional('LOG_LEVEL', 'info'),                   // 'debug', 'info', 'warn', 'error'
  },

  // ── SLA & BUSINESS RULES ─────────────────────────────────────
  // These can be changed per hospital without touching code
  sla: {
    response_hours: parseInt(optional('SLA_RESPONSE_HOURS', '12')),
    auto_approve_confidence: parseFloat(optional('AUTO_APPROVE_CONFIDENCE', '0.92')),
    auto_approve_after_hours: parseInt(optional('AUTO_APPROVE_AFTER_HOURS', '2')),
    followup_silence_days: parseInt(optional('FOLLOWUP_SILENCE_DAYS', '3')),
    post_discharge_followup_days: parseInt(optional('AUTO_FOLLOWUP_DAYS', '7')),
    annual_reminder_months: parseInt(optional('ANNUAL_REMINDER_MONTHS', '11')),
    taxi_reminder_hours: parseInt(optional('TAXI_REMINDER_HOURS', '3')),
  },

  // ── CORS / SECURITY ──────────────────────────────────────────
  security: {
    cors_origins: optional('CORS_ORIGINS', 'http://localhost:5173,http://localhost:3000')
      .split(',').map(s => s.trim()),
    rate_limit_window_ms: parseInt(optional('RATE_LIMIT_WINDOW_MS', '900000')), // 15 min

    // Sized against what the staff console actually costs, not a round
    // number. One open tab spends 18 calls on sign-in (14 collections +
    // stats + cases + drafts + notifications) and 4 per minute polling
    // for escalations after that. The old ceiling of 100 per 15 minutes
    // was below a single coordinator's idle cost: the console ran for
    // about six minutes and then every view began reporting "Could not
    // load" while the server logged 429s.
    //
    // 1000 per 15 minutes leaves room for roughly a dozen staff sharing
    // one hospital NAT address, and still stops a scripted scrape.
    // Brute-force protection is not this limiter's job - authLimiter
    // caps sign-in at 10 attempts per 15 minutes and is unchanged.
    rate_limit_max: parseInt(optional('RATE_LIMIT_MAX', '1000')),
    bcrypt_rounds: parseInt(optional('BCRYPT_ROUNDS', '12')),
  },
};

// ─────────────────────────────────────────────────────────────
// STARTUP REPORT — printed once when server starts
// ─────────────────────────────────────────────────────────────

function printStartupReport() {
  const hasMissing = credentialStatus.missing.length > 0;
  const hasOptionalMissing = credentialStatus.optional_missing.length > 0;

  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  AyuIQ — Credential & Configuration Report');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Hospital   : ${config.hospital.name}`);
  console.log(`  Environment: ${config.app.env}`);
  console.log(`  Database   : ${config.database.url ? '✅ Configured' : '⚠️  Not set — running in MOCK MODE'}`);
  console.log(`  AI Chat    : ${config.ai.chat_api_key ? `✅ ${config.ai.chat_provider} (${config.ai.models.primary})` : '⚠️  No API key — using fallback templates'}`);
  console.log(`  AI Embed   : ${config.ai.embedding_api_key ? `✅ ${config.ai.embedding_model}` : '○  Not configured — keyword search fallback'}`);
  console.log(`  Brain      : ${config.ai.chat_api_key ? `✅ ${config.ai.models.brain}` : '⚠️  No Brain AI key'}`);
  console.log(`  WhatsApp   : ${config.whatsapp.access_token ? '✅ Configured' : '○  Not configured'}`);
  console.log(`  Email      : ${config.email.gmail_refresh_token || config.email.smtp_host ? '✅ Configured' : '○  Not configured'}`);
  console.log(`  Checkfront : ${config.checkfront.api_key ? '✅ Configured' : '○  Not configured'}`);
  console.log(`  Payments   : ${[config.payment.paypal.client_id, config.payment.razorpay.key_id, config.payment.stripe.secret_key].filter(Boolean).length} gateway(s) configured`);
  console.log(`  Redis      : ${config.redis.url ? '✅ Configured' : '○  Not configured — using DB for session memory'}`);

  if (hasMissing) {
    console.log('\n  ⚠️  REQUIRED credentials not set:');
    credentialStatus.missing.forEach(({ key, description }) => {
      console.log(`     ✗ ${key}: ${description}`);
    });
  }

  if (hasOptionalMissing) {
    console.log('\n  ○  Optional credentials not set (features disabled):');
    credentialStatus.optional_missing.forEach(({ key, description }) => {
      console.log(`     ○ ${key}: ${description}`);
    });
  }

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
}

// ─────────────────────────────────────────────────────────────
// FAIL-CLOSED STARTUP VALIDATION
//
// Previously every credential was declared with optional(), the required()
// helper was never called, and middleware/auth.js granted 'hospital_admin'
// to anonymous callers whenever JWT_SECRET was absent. A single missing
// secret in a deployment therefore exposed the entire patient database.
//
// In production the process now REFUSES TO START unless the security-critical
// configuration is present and strong. In development it warns loudly.
// ─────────────────────────────────────────────────────────────

const MIN_SECRET_LENGTH = 32;

function collectFatalConfigErrors() {
  const errors = [];
  const isProduction = config.app.env === 'production';

  // Demo mode serves fabricated patients from memory. Reaching it in
  // production would mean staff acting on records that do not exist.
  if (isProduction && config.app.demo_mode) {
    errors.push('DEMO_MODE is enabled in production. Demo data must never be served to real users.');
  }

  // ── Authentication secrets ──────────────────────────────────
  const secrets = [
    ['JWT_SECRET', config.auth.jwt_secret],
    ['JWT_REFRESH_SECRET', config.auth.refresh_secret],
  ];

  for (const [name, value] of secrets) {
    if (!value) {
      errors.push(`${name} is not set. Generate one with: npm run generate-secrets`);
    } else if (value.length < MIN_SECRET_LENGTH) {
      errors.push(`${name} is only ${value.length} characters — minimum ${MIN_SECRET_LENGTH} required.`);
    }
  }

  if (
    config.auth.jwt_secret &&
    config.auth.refresh_secret &&
    config.auth.jwt_secret === config.auth.refresh_secret
  ) {
    errors.push('JWT_SECRET and JWT_REFRESH_SECRET must be different values — an access token could otherwise be replayed as a refresh token.');
  }

  // ── Database ────────────────────────────────────────────────
  // Mock mode is a development convenience. Serving patients from
  // in-memory fixtures in production would silently discard real bookings.
  if (isProduction && !config.database.url) {
    errors.push('DATABASE_URL is not set. Production must never run in MOCK MODE — patient data would not be persisted.');
  }

  // ── Transport security ──────────────────────────────────────
  if (isProduction && config.security.cors_origins.includes('*')) {
    errors.push("CORS_ORIGINS contains '*'. A wildcard origin with credentials:true allows any site to act as a logged-in staff member.");
  }

  // An enabled channel that cannot authenticate its inbound webhook is an
  // open injection point into patient records.
  if (isProduction && config.whatsapp.enabled && !config.whatsapp.app_secret) {
    errors.push('WHATSAPP_APP_SECRET is not set while WhatsApp is enabled. Inbound webhook signatures cannot be verified, so anyone who learns the webhook URL could inject fabricated patient messages.');
  }

  if (isProduction && config.instagram.enabled && !config.instagram.app_secret) {
    errors.push('INSTAGRAM_APP_SECRET is not set while Instagram is enabled. Inbound webhook signatures cannot be verified.');
  }

  if (isProduction && config.database.url && !config.database.ssl) {
    errors.push('DB_SSL is false in production. Patient data would travel to PostgreSQL unencrypted. Set DB_SSL=true.');
  }

  return errors;
}

function collectConfigWarnings() {
  const warnings = [];

  if (!config.ai.chat_api_key) {
    warnings.push('No LLM provider key configured (OPENROUTER_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY). The agent will reply with static fallback templates only.');
  }

  if (!config.ai.embedding_api_key) {
    warnings.push('No EMBEDDING_API_KEY configured. Semantic patient memory and RAG retrieval will fall back to keyword search. Note: OpenRouter cannot serve /embeddings — an OpenAI key is required for vector recall.');
  }

  if (!config.monitoring.sentry_dsn && config.app.env === 'production') {
    warnings.push('SENTRY_DSN not set — production errors will only reach container logs.');
  }

  if (config.app.env === 'production' && !process.env.WEBHOOK_API_KEY) {
    warnings.push('WEBHOOK_API_KEY not set — inbound webhook endpoints accept unauthenticated calls.');
  }

  return warnings;
}

/**
 * Validate configuration. Throws (production) or warns (development).
 * Called from server.js before any listener is opened.
 */
function validateConfigOrExit() {
  const errors = collectFatalConfigErrors();
  const warnings = collectConfigWarnings();

  if (warnings.length > 0) {
    console.warn('\n  ⚠️  Configuration warnings:');
    warnings.forEach((w) => console.warn(`     • ${w}`));
  }

  if (errors.length === 0) return;

  console.error('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.error('  ❌ FATAL CONFIGURATION ERRORS');
  console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  errors.forEach((e) => console.error(`   ✗ ${e}`));
  console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  if (config.app.env === 'production') {
    console.error('Refusing to start in production with an insecure configuration.\n');
    process.exit(1);
  }

  console.warn('Continuing in development mode — these WILL block a production start.\n');
}

module.exports = {
  config,
  printStartupReport,
  validateConfigOrExit,
  collectFatalConfigErrors,
  collectConfigWarnings,
  isPlaceholder,
};
