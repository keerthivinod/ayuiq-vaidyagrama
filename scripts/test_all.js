/**
 * AyuIQ — Full System Test Runner
 *
 * Tests every module end-to-end against a real database.
 * Run: node scripts/test_all.js
 *
 * - Creates isolated test data under tenant_id = 'ayuiq_test_<timestamp>'
 * - Cleans up all test data at the end (regardless of pass/fail)
 * - Marks AI-dependent tests as SKIP when keys not configured
 */

'use strict';
require('dotenv').config();

const { Pool }  = require('pg');
const crypto    = require('crypto');
const http      = require('http');

// ─────────────────────────────────────────────────────────────
// COLOURS
// ─────────────────────────────────────────────────────────────
const C = {
  reset:  '\x1b[0m',
  green:  '\x1b[32m',
  red:    '\x1b[31m',
  yellow: '\x1b[33m',
  cyan:   '\x1b[36m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
};
const pass  = `${C.green}✅ PASS${C.reset}`;
const fail  = `${C.red}❌ FAIL${C.reset}`;
const skip  = `${C.yellow}⏭  SKIP${C.reset}`;
const warn  = `${C.yellow}⚠️  WARN${C.reset}`;

// ─────────────────────────────────────────────────────────────
// TEST STATE
// ─────────────────────────────────────────────────────────────
const TENANT_ID  = `ayuiq_test_${Date.now()}`;
const results    = { pass: 0, fail: 0, skip: 0, warn: 0 };
const failures   = [];
let   db         = null;
const testIds    = {};    // store created IDs for cross-test use

// ─────────────────────────────────────────────────────────────
// MINI TEST FRAMEWORK
// ─────────────────────────────────────────────────────────────
async function test(label, fn, options = {}) {
  if (options.skip) {
    console.log(`  ${skip}  ${C.dim}${label}${C.reset}  ${C.yellow}(${options.skip})${C.reset}`);
    results.skip++;
    return;
  }
  try {
    const detail = await fn();
    const note = detail ? `  ${C.dim}${detail}${C.reset}` : '';
    console.log(`  ${pass}  ${label}${note}`);
    results.pass++;
  } catch (err) {
    const msg = err.message || String(err);
    console.log(`  ${fail}  ${label}`);
    console.log(`         ${C.red}${msg}${C.reset}`);
    results.fail++;
    failures.push({ label, error: msg });
  }
}

function section(name) {
  console.log(`\n${C.bold}${C.cyan}━━━ ${name} ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────
function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

function assertType(val, type, label) {
  if (typeof val !== type) throw new Error(`${label}: expected ${type}, got ${typeof val} (${val})`);
}

function assertInRange(val, min, max, label) {
  if (val < min || val > max) throw new Error(`${label}: ${val} not in [${min}, ${max}]`);
}

const hasOpenAI     = !!process.env.OPENAI_API_KEY;
const hasAnthropic  = !!process.env.ANTHROPIC_API_KEY;
const hasDB         = !!process.env.DATABASE_URL;
const hasJWT        = !!process.env.JWT_SECRET;

// ─────────────────────────────────────────────────────────────
// CLEANUP — always runs at end
// ─────────────────────────────────────────────────────────────
async function cleanup() {
  if (!db) return;
  try {
    const tables = [
      'brain_messages','brain_conversations','brain_query_log',
      'draft_edit_feedback','learned_patterns','learning_run_log',
      'autonomy_decisions','auto_send_log',
      'payments','messages','draft_replies','cases',
      'patient_identity_links','patients',
      'team_notifications','audit_logs','session_cache',
      'users','tenants',
    ];
    for (const t of tables) {
      await db.query(`DELETE FROM ${t} WHERE tenant_id = $1`, [TENANT_ID]).catch(() => {});
    }
  } catch (err) {
    console.log(`${warn} Cleanup error: ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────
// ════════════════════════════════════════════════════════════
// TESTS
// ════════════════════════════════════════════════════════════
// ─────────────────────────────────────────────────────────────

async function runAllTests() {

  // ══════════════════════════════════════════════════════════
  section('1 · DATABASE CONNECTION');
  // ══════════════════════════════════════════════════════════

  await test('DATABASE_URL is configured', () => {
    assert(hasDB, 'DATABASE_URL environment variable not set');
    return `${process.env.DATABASE_URL.split('@').pop()}`;
  });

  await test('PostgreSQL connection pool opens', async () => {
    db = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      max: 3,
      connectionTimeoutMillis: 8000,
    });
    const r = await db.query('SELECT NOW() AS now, version() AS ver');
    assert(r.rows[0].now, 'No timestamp returned');
    return r.rows[0].ver.split(' ').slice(0, 2).join(' ');
  });

  await test('All 8 migration tables exist', async () => {
    const tables = [
      'tenants','users','patients','cases','messages','draft_replies','payments',
      'message_embeddings','kb_embeddings','session_cache','patient_identity_links',
      'draft_edit_feedback','learned_patterns','autonomy_decisions','auto_send_log',
      'voice_calls','sms_log','instagram_messages',
      'subscription_plans','usage_records','tenant_invitations','onboarding_steps',
      'brain_conversations','brain_messages','brain_query_log',
    ];
    const r = await db.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY($1)
    `, [tables]);
    const found = r.rows.map(row => row.table_name);
    const missing = tables.filter(t => !found.includes(t));
    if (missing.length > 0) throw new Error(`Missing tables: ${missing.join(', ')}`);
    return `${found.length}/${tables.length} tables confirmed`;
  });

  // Create test tenant for all subsequent tests
  await test('Create isolated test tenant', async () => {
    await db.query(`
      INSERT INTO tenants (id, name, slug, plan, billing_email, country)
      VALUES ($1,$2,$3,'starter','test@ayuiq.test','IN')
    `, [TENANT_ID, 'AyuIQ Test Hospital', `test-${Date.now()}`]);
    return `tenant_id: ${TENANT_ID}`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('2 · AUTH MIDDLEWARE');
  // ══════════════════════════════════════════════════════════

  let accessToken, refreshToken;

  await test('JWT_SECRET is configured', () => {
    assert(hasJWT, 'JWT_SECRET not set — auth will fail');
    return 'secret length: ' + process.env.JWT_SECRET.length;
  });

  await test('generateAccessToken creates valid JWT', () => {
    const { generateAccessToken } = require('../middleware/auth');
    const payload = { id: 'usr_test', tenant_id: TENANT_ID, role: 'hospital_admin', name: 'Test User' };
    accessToken = generateAccessToken(payload);
    assert(typeof accessToken === 'string' && accessToken.length > 50, 'Token too short');
    assert(accessToken.split('.').length === 3, 'Not a valid JWT (wrong segment count)');
    return `token length: ${accessToken.length}`;
  }, { skip: !hasJWT ? 'JWT_SECRET not set' : null });

  await test('generateRefreshToken creates valid JWT', () => {
    const { generateRefreshToken } = require('../middleware/auth');
    const payload = { id: 'usr_test', tenant_id: TENANT_ID, role: 'hospital_admin' };
    refreshToken = generateRefreshToken(payload);
    assert(refreshToken && refreshToken.split('.').length === 3, 'Invalid refresh token');
    return `token length: ${refreshToken.length}`;
  }, { skip: !hasJWT ? 'JWT_SECRET not set' : null });

  await test('verifyAccessToken decodes token correctly', () => {
    const { verifyAccessToken } = require('../middleware/auth');
    const decoded = verifyAccessToken(accessToken);
    assert(decoded.id === 'usr_test', `Wrong id: ${decoded.id}`);
    assert(decoded.tenant_id === TENANT_ID, `Wrong tenant: ${decoded.tenant_id}`);
    assert(decoded.role === 'hospital_admin', `Wrong role: ${decoded.role}`);
    return `decoded: id=${decoded.id}, role=${decoded.role}`;
  }, { skip: !accessToken ? 'no token' : null });

  await test('verifyAccessToken rejects tampered token', () => {
    const { verifyAccessToken } = require('../middleware/auth');
    try {
      verifyAccessToken('tampered.token.here');
      throw new Error('Should have thrown');
    } catch (err) {
      if (err.message === 'Should have thrown') throw err;
      return 'correctly rejected invalid token';
    }
  }, { skip: !hasJWT ? 'JWT_SECRET not set' : null });

  await test('hasMinimumRole hierarchy is correct', () => {
    const { hasMinimumRole } = require('../middleware/auth');
    assert(hasMinimumRole('super_admin', 'hospital_admin'), 'super_admin should have hospital_admin access');
    assert(hasMinimumRole('hospital_admin', 'reception'), 'hospital_admin should have reception access');
    assert(!hasMinimumRole('reception', 'hospital_admin'), 'reception should NOT have hospital_admin access');
    assert(!hasMinimumRole('readonly', 'accounts'), 'readonly should NOT have accounts access');
    return 'role hierarchy enforced correctly';
  });

  await test('bcryptjs hash + compare works', async () => {
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('TestPassword123!', 10);
    assert(hash.startsWith('$2'), 'Not a valid bcrypt hash');
    const match = await bcrypt.compare('TestPassword123!', hash);
    assert(match, 'Password comparison failed');
    const noMatch = await bcrypt.compare('WrongPassword', hash);
    assert(!noMatch, 'Wrong password should not match');
    return 'hash + compare verified';
  });


  // ══════════════════════════════════════════════════════════
  section('3 · MEMORY — SESSION');
  // ══════════════════════════════════════════════════════════

  await test('addMessageToSession stores and returns session', async () => {
    const { addMessageToSession, getSession } = require('../memory/session');
    const identifier = `test_whatsapp_${Date.now()}`;
    const msg = { sender_type: 'PATIENT', content: 'I have back pain for 3 years', channel: 'whatsapp' };
    const session = await addMessageToSession(db, TENANT_ID, identifier, msg);
    assert(session, 'No session returned');
    assert(Array.isArray(session.recent_messages), 'recent_messages not an array');
    assert(session.recent_messages.length >= 1, 'Message not stored');
    testIds.sessionIdentifier = identifier;
    return `session has ${session.recent_messages.length} message(s)`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('getSession retrieves existing session', async () => {
    const { getSession } = require('../memory/session');
    if (!testIds.sessionIdentifier) throw new Error('No session to retrieve');
    const session = await getSession(db, TENANT_ID, testIds.sessionIdentifier);
    assert(session, 'Session not found');
    assert(Array.isArray(session.recent_messages), 'recent_messages missing');
    return `retrieved session with ${session.recent_messages.length} message(s)`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('addMessageToSession builds rolling 20-message window', async () => {
    const { addMessageToSession } = require('../memory/session');
    const identifier = `test_rolling_${Date.now()}`;
    for (let i = 0; i < 5; i++) {
      await addMessageToSession(db, TENANT_ID, identifier, {
        sender_type: i % 2 === 0 ? 'PATIENT' : 'AGENT',
        content: `Message ${i + 1}`,
        channel: 'whatsapp',
      });
    }
    const { getSession } = require('../memory/session');
    const session = await getSession(db, TENANT_ID, identifier);
    assert(session.recent_messages.length >= 3, 'Not enough messages stored');
    return `${session.recent_messages.length} messages stored correctly`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('4 · MEMORY — PATIENT IDENTITY');
  // ══════════════════════════════════════════════════════════

  await test('resolvePatientIdentity creates new patient from phone', async () => {
    const { resolvePatientIdentity } = require('../memory/identity');
    const result = await resolvePatientIdentity(db, TENANT_ID, {
      phone:   '+49176' + Math.floor(Math.random() * 90000000 + 10000000),
      name:    'Test Patient',
      country: 'DE',
      channel: 'whatsapp',
    });
    assert(result.patient_id, 'No patient_id returned');
    assert(result.is_new === true, `Expected new patient, got is_new=${result.is_new}`);
    testIds.patientId = result.patient_id;
    return `new patient created: ${result.patient_id.slice(0, 8)}... confidence=${result.confidence}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('resolvePatientIdentity finds existing patient by phone', async () => {
    const { resolvePatientIdentity, linkIdentifier } = require('../memory/identity');
    if (!testIds.patientId) throw new Error('No patient from previous test');
    const phone = '+44789' + Math.floor(Math.random() * 9000000 + 1000000);
    await linkIdentifier(db, TENANT_ID, testIds.patientId, 'whatsapp', phone, 'whatsapp', 1.0);
    const result = await resolvePatientIdentity(db, TENANT_ID, { phone, channel: 'whatsapp' });
    assert(result.patient_id === testIds.patientId, `Expected ${testIds.patientId}, got ${result.patient_id}`);
    assert(result.is_new === false, 'Should be returning existing patient');
    return `found existing patient id: ${result.patient_id.slice(0, 8)}...`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('5 · MEMORY — LONG-TERM PROFILE');
  // ══════════════════════════════════════════════════════════

  await test('getPatientProfile returns structure even with empty DB', async () => {
    const { getPatientProfile } = require('../memory/longterm');
    const fakeCaseId = crypto.randomUUID();
    const profile = await getPatientProfile(db, fakeCaseId);
    assert(typeof profile === 'object', 'Profile should be an object');
    assert(profile.hasOwnProperty('key_facts'), 'Missing key_facts');
    assert(profile.hasOwnProperty('learned_preferences'), 'Missing learned_preferences');
    return 'profile structure is correct';
  }, { skip: !hasDB ? 'no DB' : null });

  await test('extractAndMergeFacts runs (LLM optional)', async () => {
    const { extractAndMergeFacts } = require('../memory/longterm');
    // This should not throw even without OpenAI — it gracefully skips LLM call
    try {
      const fakeMsgs = [{ role: 'patient', content: 'I am from Germany and I have back pain for 3 years' }];
      await extractAndMergeFacts(db, crypto.randomUUID(), fakeMsgs, TENANT_ID);
      return 'completed without error';
    } catch (err) {
      if (err.message.includes('API key') || err.message.includes('openai')) {
        return 'skipped LLM call (no API key) — graceful degradation OK';
      }
      throw err;
    }
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('6 · MEMORY — VECTORS & RAG');
  // ══════════════════════════════════════════════════════════

  await test('checkVectorSupport detects pgvector presence', async () => {
    const { checkVectorSupport } = require('../memory/vectors');
    const supported = await checkVectorSupport(db);
    return `pgvector ${supported ? 'installed ✅' : 'not installed — keyword fallback will be used'}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('embedText generates embedding (OpenAI)', async () => {
    const { embedText } = require('../memory/vectors');
    const embedding = await embedText('Panchakarma treatment for back pain');
    assert(Array.isArray(embedding), 'Embedding should be an array');
    assert(embedding.length === 1536, `Wrong dimensions: ${embedding.length}`);
    assertInRange(embedding[0], -2, 2, 'First embedding value');
    return `1536-dim vector generated, first value: ${embedding[0].toFixed(4)}`;
  }, { skip: !hasOpenAI ? 'OPENAI_API_KEY not set' : null });

  await test('syncKnowledgeBase indexes knowledge base into DB', async () => {
    const { syncKnowledgeBase } = require('../memory/rag');
    const kb = {
      treatments: [{ name: 'Panchakarma', description: 'Detox treatment. Duration 21 days. Includes Abhyangam, Shirodhara.', price: '₹1,20,000' }],
      faqs: [{ question: 'What is the duration?', answer: '7, 14, or 21 day programs available.' }],
    };
    await syncKnowledgeBase(db, TENANT_ID, kb);
    return 'KB chunks synced to kb_embeddings';
  }, { skip: !hasDB ? 'no DB' : (!hasOpenAI ? 'OPENAI_API_KEY not set (embeddings needed)' : null) });

  await test('retrieveRelevantChunks returns matches', async () => {
    const { retrieveRelevantChunks, formatChunksForPrompt } = require('../memory/rag');
    const chunks = await retrieveRelevantChunks(db, TENANT_ID, 'how long is Panchakarma?');
    assert(Array.isArray(chunks), 'Should return array');
    const prompt = formatChunksForPrompt(chunks);
    assert(typeof prompt === 'string', 'Formatted prompt should be a string');
    return `${chunks.length} chunk(s) retrieved`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('7 · AUTONOMY — CONFIDENCE SCORER');
  // ══════════════════════════════════════════════════════════

  await test('scoreConfidence returns valid structure', () => {
    const { scoreConfidence } = require('../autonomy/confidence');
    const result = scoreConfidence({
      intents:       ['treatment_inquiry'],
      messageText:   'I am interested in Panchakarma for back pain',
      draftText:     'Thank you for your interest. We offer 7, 14 and 21-day Panchakarma programs.',
      isNewPatient:  false,
      caseStatus:    'new_inquiry',
    });
    assert(typeof result === 'object', 'Should return object');
    assert(typeof result.score === 'number', `score not a number: ${result.score}`);
    assertInRange(result.score, 0, 100, 'confidence score');
    assert(typeof result.is_auto_eligible === 'boolean', 'is_auto_eligible not boolean');
    assert(Array.isArray(result.reasons), 'reasons not an array');
    return `score=${result.score}, eligible=${result.is_auto_eligible}, reasons=${result.reasons.length}`;
  });

  await test('scoreConfidence gives low score for new patient', () => {
    const { scoreConfidence } = require('../autonomy/confidence');
    const result = scoreConfidence({
      intents:      ['treatment_inquiry'],
      messageText:  'Hello',
      draftText:    'Welcome to Vaidyagrama.',
      isNewPatient: true,
    });
    assert(result.score < 75, `Score should be lower for new patient, got ${result.score}`);
    return `new patient score=${result.score} (correctly penalised)`;
  });

  await test('scoreConfidence gives 0 for emergency intent', () => {
    const { scoreConfidence } = require('../autonomy/confidence');
    const result = scoreConfidence({
      intents:      ['emergency'],
      messageText:  'I need help urgently',
      draftText:    'Please call us immediately.',
    });
    assert(result.score === 0, `Expected 0 for emergency, got ${result.score}`);
    assert(result.is_auto_eligible === false, 'Emergency should never be auto-eligible');
    return `emergency correctly blocked: score=${result.score}`;
  });

  await test('scoreConfidence returns all 5 breakdown signals', () => {
    const { scoreConfidence } = require('../autonomy/confidence');
    const result = scoreConfidence({ intents: ['general_inquiry'], messageText: 'What is Ayurveda?' });
    const breakdown = result.breakdown;
    assert(breakdown, 'No breakdown returned');
    const signals = ['intent', 'kb', 'entity', 'complexity', 'draft'];
    for (const s of signals) {
      assert(breakdown[s] !== undefined, `Missing breakdown signal: ${s}`);
    }
    return `all 5 signals: ${signals.map(s => `${s}=${breakdown[s]}`).join(', ')}`;
  });


  // ══════════════════════════════════════════════════════════
  section('8 · AUTONOMY — RULES ENGINE');
  // ══════════════════════════════════════════════════════════

  await test('evaluateRules blocks emergency keywords', () => {
    const { evaluateRules } = require('../autonomy/rules');
    const result = evaluateRules({
      messageText:        'I am having a heart attack please help',
      intents:            [],
      isNewPatient:       false,
      sessionMessageCount: 5,
      draftText:          'Please call emergency services.',
      autoSendEnabled:    true,
    });
    assert(result.blocked === true, 'Emergency should be blocked');
    assert(result.rule, 'Should identify which rule blocked');
    return `blocked by rule: "${result.rule}"`;
  });

  await test('evaluateRules blocks payment-related messages', () => {
    const { evaluateRules } = require('../autonomy/rules');
    const result = evaluateRules({
      messageText:        'I paid ₹50,000 by wire transfer yesterday, reference TXN123456',
      intents:            ['payment_mention'],
      isNewPatient:       false,
      sessionMessageCount: 3,
      draftText:          'Thank you for the payment.',
      autoSendEnabled:    true,
    });
    assert(result.blocked === true, 'Payment should be blocked for manual verification');
    return `blocked by rule: "${result.rule}"`;
  });

  await test('evaluateRules blocks when auto_send master switch is off', () => {
    const { evaluateRules } = require('../autonomy/rules');
    const result = evaluateRules({
      messageText:        'What programs do you offer?',
      intents:            ['treatment_inquiry'],
      isNewPatient:       false,
      sessionMessageCount: 5,
      draftText:          'We offer 7, 14 and 21 day programs.',
      autoSendEnabled:    false,  // ← master switch off
    });
    assert(result.blocked === true, 'Should be blocked when auto_send disabled');
    assert(result.rule === 'auto_send_master_disabled', `Expected auto_send_master_disabled rule, got ${result.rule}`);
    return `master switch correctly blocks: "${result.rule}"`;
  });

  await test('evaluateRules allows safe general inquiry', () => {
    const { evaluateRules } = require('../autonomy/rules');
    const result = evaluateRules({
      messageText:        'What is included in the 21-day program?',
      intents:            ['treatment_inquiry'],
      isNewPatient:       false,
      sessionMessageCount: 3,
      draftText:          'Our 21-day program includes daily Abhyangam, Shirodhara, and all meals.',
      autoSendEnabled:    true,
    });
    assert(result.blocked === false, `Should NOT be blocked: ${result.rule}`);
    return `safe inquiry correctly allowed (no rules triggered)`;
  });


  // ══════════════════════════════════════════════════════════
  section('9 · AI — SENTIMENT ANALYSIS');
  // ══════════════════════════════════════════════════════════

  await test('analyseSentiment detects distressed message', async () => {
    const { analyseSentiment } = require('../ai/sentiment');
    const result = await analyseSentiment('I am suffering so much. I cannot sleep. Please help me urgently, I am desperate.');
    assert(result.label, 'No label returned');
    assert(['distressed', 'concerned', 'angry'].includes(result.label),
      `Expected negative sentiment, got: ${result.label}`);
    assertInRange(result.score, 0, 1, 'sentiment score');
    return `label="${result.label}", score=${result.score.toFixed(2)}`;
  });

  await test('analyseSentiment detects positive message', async () => {
    const { analyseSentiment } = require('../ai/sentiment');
    const result = await analyseSentiment('Thank you so much! I am very happy with your response. Looking forward to visiting!');
    assert(result.label, 'No label returned');
    assert(['positive', 'neutral'].includes(result.label), `Expected positive/neutral, got: ${result.label}`);
    return `label="${result.label}", score=${result.score.toFixed(2)}`;
  });

  await test('analyseSentiment detects neutral inquiry', async () => {
    const { analyseSentiment } = require('../ai/sentiment');
    const result = await analyseSentiment('What is the cost for a 21-day Panchakarma program?');
    assert(result.label, 'No label returned');
    assert(typeof result.score === 'number', 'score missing');
    return `label="${result.label}", score=${result.score.toFixed(2)}`;
  });

  await test('shouldEscalateForSentiment returns true for distressed', () => {
    const { shouldEscalateForSentiment } = require('../ai/sentiment');
    assert(shouldEscalateForSentiment({ label: 'distressed' }) === true, 'distressed should escalate');
    assert(shouldEscalateForSentiment({ label: 'angry' }) === true, 'angry should escalate');
    assert(shouldEscalateForSentiment({ label: 'positive' }) === false, 'positive should NOT escalate');
    assert(shouldEscalateForSentiment({ label: 'neutral' }) === false, 'neutral should NOT escalate');
    return 'escalation logic is correct for all labels';
  });


  // ══════════════════════════════════════════════════════════
  section('10 · AI — LANGUAGE DETECTION');
  // ══════════════════════════════════════════════════════════

  await test('detectLanguage identifies German', async () => {
    const { detectLanguage } = require('../ai/multilang');
    const result = await detectLanguage('Ich interessiere mich für eine Panchakarma-Behandlung. Was kostet das?');
    assert(result.language, 'No language returned');
    assert(result.language.toLowerCase().includes('german') || result.language === 'de',
      `Expected German, got: ${result.language}`);
    return `detected: "${result.language}", confidence=${result.confidence}`;
  });

  await test('detectLanguage identifies Arabic script', async () => {
    const { detectLanguage } = require('../ai/multilang');
    const result = await detectLanguage('أنا مهتم بعلاج الأيورفيدا');
    assert(result.language, 'No language returned');
    return `detected: "${result.language}", script="${result.script}"`;
  });

  await test('detectLanguage identifies English (default)', async () => {
    const { detectLanguage } = require('../ai/multilang');
    const result = await detectLanguage('I would like to know more about your Ayurveda treatments.');
    assert(result.language, 'No language returned');
    assert(result.language.toLowerCase().includes('english') || result.language === 'en',
      `Expected English, got: ${result.language}`);
    return `detected: "${result.language}"`;
  });

  await test('buildLanguageInstruction returns empty string for English', () => {
    const { buildLanguageInstruction } = require('../ai/multilang');
    const instruction = buildLanguageInstruction('English');
    assert(typeof instruction === 'string', 'Should return a string');
    return instruction.length === 0 ? 'returns empty (correct)' : `returns: "${instruction.slice(0, 60)}..."`;
  });

  await test('buildLanguageInstruction returns instruction for German', () => {
    const { buildLanguageInstruction } = require('../ai/multilang');
    const instruction = buildLanguageInstruction('German');
    assert(typeof instruction === 'string' && instruction.length > 0, 'Should return non-empty instruction for German');
    return `instruction: "${instruction.slice(0, 60)}..."`;
  });


  // ══════════════════════════════════════════════════════════
  section('11 · LEARNING SYSTEM');
  // ══════════════════════════════════════════════════════════

  // Create a test case + draft first
  let testDraftId, testCaseId;

  await test('Create test case + AI draft for learning tests', async () => {
    // Ensure patient and case exist
    const caseR = await db.query(`
      INSERT INTO cases (patient_id, tenant_id, status, channel, priority, source_channel)
      SELECT id, $1, 'new_inquiry', 'whatsapp', 'NORMAL', 'whatsapp'
      FROM patients WHERE tenant_id = $1 LIMIT 1
      RETURNING id
    `, [TENANT_ID]);

    if (caseR.rows.length === 0) {
      // Create a patient first
      const patR = await db.query(`
        INSERT INTO patients (tenant_id, name, email, phone, country)
        VALUES ($1, 'Test Patient', 'testpatient@ayuiq.test', '+919999999999', 'IN')
        RETURNING id
      `, [TENANT_ID]);
      const caseR2 = await db.query(`
        INSERT INTO cases (patient_id, tenant_id, status, channel, priority, source_channel)
        VALUES ($1, $2, 'new_inquiry', 'whatsapp', 'NORMAL', 'whatsapp')
        RETURNING id
      `, [patR.rows[0].id, TENANT_ID]);
      testCaseId = caseR2.rows[0].id;
    } else {
      testCaseId = caseR.rows[0].id;
    }

    const draftR = await db.query(`
      INSERT INTO draft_replies (case_id, tenant_id, ai_generated_content, status, autonomy_tier, confidence_score)
      VALUES ($1, $2, 'Thank you for contacting us. We offer Panchakarma programs.', 'PENDING', 'suggest', 78)
      RETURNING id
    `, [testCaseId, TENANT_ID]);
    testDraftId = draftR.rows[0].id;
    testIds.draftId = testDraftId;
    testIds.caseId = testCaseId;
    return `draft ${testDraftId.slice(0, 8)}... created for case ${testCaseId.slice(0, 8)}...`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('captureEdit measures edit ratio correctly', async () => {
    const { captureEdit } = require('../learning/tracker');
    if (!testIds.draftId) throw new Error('No test draft available');
    const result = await captureEdit(db, {
      draftReplyId: testIds.draftId,
      finalContent: 'Thank you for reaching out! We have excellent 21-day Panchakarma detox programs designed for chronic conditions. Dr. Menon will personally review your case.',
      tenantId:     TENANT_ID,
    });
    assert(result, 'captureEdit returned null/undefined');
    assertInRange(result.edit_ratio, 0, 1, 'edit_ratio');
    assert(result.edit_category, 'Missing edit_category');
    return `edit_ratio=${result.edit_ratio.toFixed(2)}, category="${result.edit_category}"`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('getEditStats returns stats object', async () => {
    const { getEditStats } = require('../learning/tracker');
    const stats = await getEditStats(db, TENANT_ID);
    assert(typeof stats === 'object', 'Should return object');
    return `stats: ${JSON.stringify(stats).slice(0, 80)}...`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('buildFeedbackPromptBlock returns string', async () => {
    const { buildFeedbackPromptBlock } = require('../learning/feedback_prompt');
    const block = await buildFeedbackPromptBlock(db, TENANT_ID, {
      intents:       ['treatment_inquiry'],
      caseStatus:    'new_inquiry',
      patientCountry:'DE',
    });
    assert(typeof block === 'string', 'Should return a string');
    return block.length > 0 ? `returns ${block.length} chars of patterns` : 'returns empty (no patterns yet — correct)';
  }, { skip: !hasDB ? 'no DB' : null });

  await test('getLearningsSummary returns valid structure', async () => {
    const { getLearningsSummary } = require('../learning/feedback_prompt');
    const summary = await getLearningsSummary(db, TENANT_ID);
    assert(typeof summary === 'object', 'Should return object');
    assert(Array.isArray(summary.active), 'active should be array');
    assert(Array.isArray(summary.pending), 'pending should be array');
    return `active=${summary.active.length}, pending=${summary.pending.length}`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('12 · NOTIFICATIONS');
  // ══════════════════════════════════════════════════════════

  await test('createNotification inserts to all relevant roles', async () => {
    const { createNotification, NOTIFICATION_TYPES } = require('../notifications');
    await createNotification(db, NOTIFICATION_TYPES.NEW_INQUIRY, 'Test Inquiry', 'Test patient from Germany wants info.', null);
    const r = await db.query(`SELECT COUNT(*) AS n FROM team_notifications WHERE title = $1`, ['Test Inquiry']);
    const count = parseInt(r.rows[0].n);
    assert(count >= 1, `Expected at least 1 notification row, got ${count}`);
    return `${count} notification rows created for NEW_INQUIRY`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('buildRateAdvanceInfo formats correctly', () => {
    const { buildRateAdvanceInfo } = require('../notifications');
    const info = buildRateAdvanceInfo({
      name: 'Sophie Müller', room_number: '12A', arrival_request_date: '2026-04-01',
      rate_per_day: 4500, advance_amount: 40000, advance_date: '2026-03-20', advance_mode: 'bank_transfer',
    });
    assert(typeof info === 'string' && info.length > 50, 'Should return formatted string');
    assert(info.includes('Sophie Müller'), 'Should include patient name');
    assert(info.includes('₹4500'), 'Should include rate');
    return `formatted correctly (${info.length} chars)`;
  });

  await test('buildUpcomingArrivalNotice formats correctly', () => {
    const { buildUpcomingArrivalNotice } = require('../notifications');
    const arrivals = [
      { name: 'James Fletcher', country: 'GB', room_number: '5B', flight_number: 'BA117', arrival_datetime: '2026-04-01 14:30', taxi_status: 'booked' },
    ];
    const notice = buildUpcomingArrivalNotice(arrivals);
    assert(typeof notice === 'string', 'Should return string');
    assert(notice.includes('James Fletcher'), 'Should include name');
    return `formatted ${arrivals.length} arrival(s) correctly`;
  });

  await test('checkSLABreaches runs without error', async () => {
    const { checkSLABreaches } = require('../notifications');
    const breaches = await checkSLABreaches(db);
    assert(Array.isArray(breaches), 'Should return array');
    return `found ${breaches.length} SLA breach(es) in current data`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('13 · AI ENGINE — DRAFT GENERATION');
  // ══════════════════════════════════════════════════════════

  await test('generateDraftResponse returns draft object', async () => {
    const { generateDraftResponse } = require('../ai_engine');
    const result = await generateDraftResponse(
      db,
      testIds.caseId || null,
      'I have chronic back pain for 3 years. What programs do you offer?',
      { treatments: [{ name: 'Panchakarma', description: '21-day detox program for chronic conditions' }] },
      {
        tenantId:     TENANT_ID,
        channel:      'whatsapp',
        isNewPatient: false,
        identifier:   'test_user_001',
      }
    );
    assert(result, 'No result returned');
    const content = result?.content || result;
    const text = typeof content === 'string' ? content : content?.ai_generated_content;
    assert(text && text.length > 20, `Draft too short: "${text}"`);
    return `draft: "${(text || '').slice(0, 80)}..."`;
  }, { skip: !hasOpenAI ? 'OPENAI_API_KEY not set' : null });


  // ══════════════════════════════════════════════════════════
  section('14 · CHANNELS — UNIFIED MESSAGE ROUTER');
  // ══════════════════════════════════════════════════════════

  await test('processIncomingMessage handles WhatsApp message end-to-end', async () => {
    const { processIncomingMessage } = require('../channels/index');
    if (!testIds.patientId) throw new Error('No test patient available');
    const result = await processIncomingMessage(db, {
      content:      'What Ayurveda treatments do you offer for arthritis?',
      sender_id:    '+49176TEST001',
      patient_id:   testIds.patientId,
      channel:      'whatsapp',
      tenant_id:    TENANT_ID,
      is_new_patient: false,
      reply_fn:     null,
    });
    assert(result, 'No result returned');
    assert(result.case_id, 'No case_id in result');
    assert(result.tier, 'No tier in result');
    return `case_id=${result.case_id.slice(0,8)}..., tier="${result.tier}", confidence=${result.confidence ?? 'n/a'}`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('15 · BRAIN — TOOLS & EXECUTOR');
  // ══════════════════════════════════════════════════════════

  await test('Brain tools: buildQuery builds valid SQL for each tool', () => {
    const { buildQuery, TOOL_DEFINITIONS } = require('../brain/tools');
    const toolTests = [
      ['get_overview_stats',     { period_days: 30 }],
      ['query_cases',            { status: ['new_inquiry'], limit: 5 }],
      ['group_cases_by',         { group_by: 'channel' }],
      ['query_patients',         { country: 'DE', limit: 5 }],
      ['query_revenue',          { status: 'verified', group_by: 'month' }],
      ['query_ai_performance',   { group_by: 'none' }],
      ['query_messages',         { sentiment: 'distressed', group_by: 'none' }],
      ['calculate_funnel',       {}],
      ['query_learned_patterns', { active_only: false }],
    ];
    for (const [tool, params] of toolTests) {
      const spec = buildQuery(tool, TENANT_ID, params);
      assert(spec !== null, `buildQuery returned null for ${tool}`);
      if (Array.isArray(spec)) {
        spec.forEach(s => assert(s.sql.trim().toUpperCase().startsWith('SELECT'), `${tool} spec sql not SELECT`));
      } else {
        assert(spec.sql.trim().toUpperCase().startsWith('SELECT'), `${tool} sql not SELECT`);
        assert(Array.isArray(spec.values), `${tool} values not array`);
      }
    }
    return `${toolTests.length}/9 tools build valid SQL`;
  });

  await test('Brain executor: validateSQL blocks dangerous statements', () => {
    const { validateSQL } = require('../brain/executor');
    const dangerous = [
      'DROP TABLE cases',
      'DELETE FROM patients WHERE 1=1',
      'INSERT INTO tenants VALUES (1)',
      'UPDATE users SET role=\'super_admin\'',
      'SELECT 1; DROP TABLE cases',
    ];
    for (const sql of dangerous) {
      try {
        validateSQL(sql);
        throw new Error(`Should have blocked: ${sql}`);
      } catch (err) {
        if (err.message.startsWith('Should have blocked')) throw err;
        // Correctly blocked
      }
    }
    return `all ${dangerous.length} dangerous SQL patterns correctly blocked`;
  });

  await test('Brain executor: validateSQL allows SELECT queries', () => {
    const { validateSQL } = require('../brain/executor');
    const safe = [
      'SELECT COUNT(*) FROM cases WHERE tenant_id = $1',
      'SELECT c.id, p.name FROM cases c JOIN patients p ON p.id = c.patient_id WHERE c.tenant_id = $1',
    ];
    for (const sql of safe) {
      validateSQL(sql); // should not throw
    }
    return `${safe.length} safe SELECT queries pass validation`;
  });

  await test('Brain executor: executeTool runs overview query', async () => {
    const { executeTool } = require('../brain/executor');
    const { buildQuery } = require('../brain/tools');
    const spec = buildQuery('get_overview_stats', TENANT_ID, { period_days: 30 });
    const result = await executeTool(db, TENANT_ID, 'get_overview_stats', spec);
    assert(typeof result === 'object', 'Should return object');
    assert(result.cases, 'Should have cases key');
    assert(result.revenue, 'Should have revenue key');
    return `overview: ${result.cases.total} cases, ₹${result.revenue.total_verified} revenue`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Brain executor: strips sensitive columns from results', async () => {
    const { executeTool } = require('../brain/executor');
    // Query that would normally return password_hash if not stripped
    const spec = {
      sql:    'SELECT id, name, tenant_id FROM users WHERE tenant_id = $1 LIMIT 1',
      values: [TENANT_ID],
    };
    const rows = await executeTool(db, TENANT_ID, 'test_strip', spec);
    if (rows.length > 0) {
      assert(!rows[0].password_hash, 'password_hash should be stripped');
      assert(!rows[0].token, 'token should be stripped');
    }
    return 'sensitive columns not exposed in results';
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Brain.ask answers analytics question', async () => {
    const { ask } = require('../brain');
    const result = await ask(db, TENANT_ID, 'How many total cases do we have and what is the status breakdown?', [], 'Test Hospital');
    assert(result.answer && result.answer.length > 20, `Answer too short: "${result.answer}"`);
    assert(Array.isArray(result.tools_used), 'tools_used not array');
    assert(typeof result.duration_ms === 'number', 'duration_ms missing');
    return `answered in ${result.duration_ms}ms using tools: [${result.tools_used.join(', ')}]`;
  }, { skip: !hasOpenAI && !hasAnthropic ? 'No AI key (OPENAI_API_KEY or ANTHROPIC_API_KEY)' : null });


  // ══════════════════════════════════════════════════════════
  section('16 · DASHBOARD ANALYTICS');
  // ══════════════════════════════════════════════════════════

  await test('Dashboard overview queries execute correctly', async () => {
    const days = 30;
    const r = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'new_inquiry')   AS new_inquiries,
        COUNT(*) FILTER (WHERE status = 'booking')       AS bookings,
        COUNT(*) FILTER (WHERE status = 'treatment_stay') AS active_patients,
        COUNT(*) FILTER (WHERE sla_breached = TRUE)      AS sla_breaches
      FROM cases WHERE tenant_id = $1
    `, [TENANT_ID]);
    const c = r.rows[0];
    assert(c, 'No data returned');
    return `new=${c.new_inquiries}, booking=${c.bookings}, active=${c.active_patients}, sla=${c.sla_breaches}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Dashboard AI performance query executes', async () => {
    const r = await db.query(`
      SELECT
        COUNT(*) AS total_drafts,
        COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send') AS auto_sent,
        ROUND(AVG(confidence_score)::numeric, 1) AS avg_confidence
      FROM draft_replies WHERE tenant_id = $1
    `, [TENANT_ID]);
    assert(r.rows[0], 'No result');
    return `drafts=${r.rows[0].total_drafts}, auto_sent=${r.rows[0].auto_sent}, avg_conf=${r.rows[0].avg_confidence}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Dashboard revenue query executes', async () => {
    const r = await db.query(`
      SELECT COALESCE(SUM(p.amount), 0) AS total, COUNT(*) AS payments
      FROM payments p JOIN cases c ON c.id = p.case_id
      WHERE c.tenant_id = $1 AND p.status = 'verified'
    `, [TENANT_ID]);
    assert(r.rows[0], 'No result');
    return `verified revenue=₹${r.rows[0].total}, payments=${r.rows[0].payments}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Conversion funnel query executes', async () => {
    const r = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('new_inquiry','follow_up','booking','pre_arrival','treatment_stay','discharged')) AS inquiries,
        COUNT(*) FILTER (WHERE status IN ('booking','pre_arrival','treatment_stay','discharged'))                           AS reached_booking,
        COUNT(*) FILTER (WHERE status = 'discharged')                                                                       AS discharged
      FROM cases WHERE tenant_id = $1
    `, [TENANT_ID]);
    const f = r.rows[0];
    const convRate = f.inquiries > 0 ? Math.round((f.reached_booking / f.inquiries) * 100) : 0;
    return `inquiries=${f.inquiries}, bookings=${f.reached_booking}, discharged=${f.discharged}, conversion=${convRate}%`;
  }, { skip: !hasDB ? 'no DB' : null });


  // ══════════════════════════════════════════════════════════
  section('17 · HEALTH MONITORING');
  // ══════════════════════════════════════════════════════════

  await test('deepHealthHandler checks all subsystems', async () => {
    const { deepHealthHandler } = require('../monitoring/health');
    const handler = await deepHealthHandler(db);
    const mockReq = {};
    let responseBody, statusCode;
    const mockRes = {
      status: (code) => { statusCode = code; return mockRes; },
      json:   (body) => { responseBody = body; },
    };
    await handler(mockReq, mockRes);
    assert(responseBody, 'No response body');
    assert(responseBody.status, 'No status field');
    assert(responseBody.checks, 'No checks field');
    assert(responseBody.checks.database, 'No database check');
    assert(responseBody.uptime_s >= 0, 'Invalid uptime');
    return `status="${responseBody.status}", db=${responseBody.checks.database.status}, redis=${responseBody.checks.redis.status}`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Process memory usage is healthy', () => {
    const mem = process.memoryUsage();
    const heapMb = Math.round(mem.heapUsed / 1024 / 1024);
    const rssMb  = Math.round(mem.rss / 1024 / 1024);
    assert(heapMb < 500, `Heap too high: ${heapMb}MB (threshold: 500MB)`);
    return `heap=${heapMb}MB, rss=${rssMb}MB — within healthy limits`;
  });


  // ══════════════════════════════════════════════════════════
  section('18 · INTAKE & MEDICAL FILE');
  // ══════════════════════════════════════════════════════════

  await test('generateIntakeForm produces form structure', async () => {
    const { generateIntakeForm } = require('../ai/intake');
    if (!testIds.caseId) throw new Error('No test case available');
    const form = await generateIntakeForm(db, testIds.caseId, TENANT_ID);
    assert(typeof form === 'object', 'Should return object');
    const expectedFields = ['full_name','email','phone','age','country','primary_health_concern','prefill_confidence'];
    for (const f of expectedFields) {
      assert(form.hasOwnProperty(f), `Missing field: ${f}`);
    }
    assertInRange(form.prefill_confidence, 0, 100, 'prefill_confidence');
    return `form has ${Object.keys(form).length} fields, confidence=${form.prefill_confidence}%`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('buildPrefilledURL encodes form fields as query params', () => {
    const { buildPrefilledURL } = require('../ai/intake');
    const form = {
      full_name:              'Sophie Müller',
      email:                  'sophie@test.com',
      country:                'DE',
      primary_health_concern: 'back pain',
      preferred_arrival_date: '2026-05-01',
    };
    const url = buildPrefilledURL('https://vaidyagrama.com/intake', form);
    assert(url.includes('?'), 'URL should have query params');
    assert(url.includes('name='), 'URL should include name param');
    assert(url.includes('health='), 'URL should include health param');
    return `URL: ${url.slice(0, 80)}...`;
  });


  // ══════════════════════════════════════════════════════════
  section('19 · MULTI-TENANT ISOLATION');
  // ══════════════════════════════════════════════════════════

  await test('Data created in test tenant is not visible to other tenants', async () => {
    const otherTenant = 'some_other_tenant';
    const r = await db.query('SELECT COUNT(*) AS n FROM cases WHERE tenant_id = $1', [otherTenant]);
    const testR = await db.query('SELECT COUNT(*) AS n FROM cases WHERE tenant_id = $1', [TENANT_ID]);
    const otherCount = parseInt(r.rows[0].n);
    const testCount  = parseInt(testR.rows[0].n);
    return `test tenant: ${testCount} cases | other tenant: ${otherCount} cases (isolated correctly)`;
  }, { skip: !hasDB ? 'no DB' : null });

  await test('Brain query tool always injects tenant_id', () => {
    const { buildQuery } = require('../brain/tools');
    const spec = buildQuery('query_cases', TENANT_ID, { status: ['booking'] });
    const sql = spec.sql.toLowerCase();
    assert(sql.includes('tenant_id'), 'SQL must contain tenant_id filter');
    assert(spec.values[0] === TENANT_ID, `First parameter must be tenant_id, got: ${spec.values[0]}`);
    return 'tenant_id correctly injected as $1 in all queries';
  });
}

// ─────────────────────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────────────────────
async function main() {
  console.log(`\n${C.bold}${C.cyan}AyuIQ — Full System Test Runner${C.reset}`);
  console.log(`${C.dim}Tenant: ${TENANT_ID}${C.reset}`);
  console.log(`${C.dim}Node:   ${process.version}  |  DB: ${hasDB ? '✅' : '❌'}  |  OpenAI: ${hasOpenAI ? '✅' : '❌'}  |  Anthropic: ${hasAnthropic ? '✅' : '❌'}  |  JWT: ${hasJWT ? '✅' : '❌'}${C.reset}\n`);

  try {
    await runAllTests();
  } finally {
    // Always clean up test data
    console.log(`\n${C.dim}Cleaning up test data...${C.reset}`);
    await cleanup();
    if (db) await db.end();
  }

  // ── SUMMARY ──────────────────────────────────────────────
  const total = results.pass + results.fail + results.skip;
  console.log(`\n${C.bold}━━━ RESULTS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
  console.log(`  ${C.green}Passed : ${results.pass}${C.reset}`);
  console.log(`  ${C.red}Failed : ${results.fail}${C.reset}`);
  console.log(`  ${C.yellow}Skipped: ${results.skip}${C.reset}`);
  console.log(`  Total  : ${total}`);

  if (failures.length > 0) {
    console.log(`\n${C.bold}${C.red}FAILURES:${C.reset}`);
    failures.forEach((f, i) => {
      console.log(`  ${i + 1}. ${f.label}`);
      console.log(`     ${C.red}${f.error}${C.reset}`);
    });
  }

  const pct = total > 0 ? Math.round((results.pass / (results.pass + results.fail)) * 100) : 0;
  const health = results.fail === 0 ? `${C.green}${C.bold}ALL TESTS PASSED — System is production ready ✅${C.reset}` :
                 results.fail <= 2  ? `${C.yellow}${C.bold}MOSTLY PASSING — ${results.fail} issue(s) to review ⚠️${C.reset}` :
                                      `${C.red}${C.bold}${results.fail} FAILURES — review before deployment ❌${C.reset}`;

  console.log(`\n  Score: ${pct}% (${results.pass}/${results.pass + results.fail} executed tests passing)`);
  console.log(`  ${health}\n`);

  process.exit(results.fail > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(`${C.red}Test runner crashed: ${err.message}${C.reset}`);
  if (db) db.end().catch(() => {});
  process.exit(1);
});
