/**
 * AyuIQ — Voice Call Handler + Transcription
 *
 * Handles inbound call events from Exotel or Twilio.
 * After a call ends, downloads the recording and transcribes
 * it via OpenAI Whisper, then routes transcript to the AI engine
 * exactly like a written message.
 *
 * Supported events:
 *   POST /webhooks/voice/exotel   — Exotel passthru / recording ready
 *   POST /webhooks/voice/twilio   — Twilio StatusCallback
 *
 * Public API:
 *   handleExotelCallback(req, res, db, tenantId)
 *   handleTwilioCallback(req, res, db, tenantId)
 *   transcribeRecording(recordingUrl) → string
 */

const fs      = require('fs');
const path    = require('path');
const os      = require('os');
const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// EXOTEL CALLBACK
// ─────────────────────────────────────────────────────────────

async function handleExotelCallback(req, res, db, tenantId = 'default') {
  res.sendStatus(200);
  const { CallSid, From, To, Status, RecordingUrl, Duration } = req.body;

  if (Status !== 'completed' || !RecordingUrl) return;

  logger.info('Voice call completed (Exotel)', { call_sid: CallSid, duration: Duration });

  await processCallRecording(db, {
    callSid:      CallSid,
    from:         From,
    to:           To,
    durationSecs: parseInt(Duration || '0'),
    recordingUrl: RecordingUrl,
    provider:     'exotel',
    tenantId,
  });
}

// ─────────────────────────────────────────────────────────────
// TWILIO CALLBACK
// ─────────────────────────────────────────────────────────────

async function handleTwilioCallback(req, res, db, tenantId = 'default') {
  res.sendStatus(200);
  const { CallSid, From, To, CallStatus, RecordingUrl, CallDuration } = req.body;

  if (CallStatus !== 'completed' || !RecordingUrl) return;

  logger.info('Voice call completed (Twilio)', { call_sid: CallSid });

  await processCallRecording(db, {
    callSid:      CallSid,
    from:         From,
    to:           To,
    durationSecs: parseInt(CallDuration || '0'),
    recordingUrl: RecordingUrl,
    provider:     'twilio',
    tenantId,
  });
}

// ─────────────────────────────────────────────────────────────
// PROCESS CALL RECORDING
// Downloads → transcribes → routes to AI engine
// ─────────────────────────────────────────────────────────────

async function processCallRecording(db, { callSid, from, to, durationSecs, recordingUrl, provider, tenantId }) {
  // Resolve patient identity from caller number
  const { resolvePatientIdentity } = require('../memory');
  const { patient_id, is_new } = await resolvePatientIdentity(db, tenantId, {
    phone:   from,
    channel: 'voice',
  });

  // Transcribe the recording
  let transcript = null;
  try {
    transcript = await transcribeRecording(recordingUrl, provider);
  } catch (err) {
    logger.warn('Voice transcription failed', { error: err.message, call_sid: callSid });
    transcript = '[Voice message — transcription unavailable]';
  }

  // Store call in voice_calls
  let callDbId = null;
  if (db) {
    try {
      const r = await db.query(`
        INSERT INTO voice_calls
          (case_id, patient_id, tenant_id, call_sid, provider, direction,
           from_number, to_number, duration_secs, recording_url,
           transcript, transcript_model, status, ended_at)
        VALUES (NULL, $1, $2, $3, $4, 'inbound', $5, $6, $7, $8, $9, $10, 'completed', NOW())
        RETURNING id
      `, [patient_id, tenantId, callSid, provider, from, to, durationSecs, recordingUrl, transcript, 'whisper-1']);
      callDbId = r.rows[0]?.id;
    } catch (err) {
      logger.warn('voice_calls DB insert error', { error: err.message });
    }
  }

  // Route transcript to AI engine as if it were a written message
  if (transcript && transcript !== '[Voice message — transcription unavailable]' && db) {
    try {
      const { processIncomingMessage } = require('./index');
      await processIncomingMessage(db, {
        content:     `[Voice call transcript — ${durationSecs}s]\n${transcript}`,
        sender_id:   from,
        patient_id,
        message_id:  null,
        channel:     'voice',
        tenant_id:   tenantId,
        is_new_patient: is_new,
        reply_fn:    (replyText) => {
          // Voice replies go back as SMS (can't call back automatically)
          const { sendSMS } = require('./sms');
          return sendSMS(from, replyText, provider === 'exotel' ? 'exotel' : 'twilio');
        },
        metadata: { call_id: callDbId, duration_secs: durationSecs },
      });
    } catch (err) {
      logger.error('Voice processIncomingMessage error', { error: err.message });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// TRANSCRIBE RECORDING
// Downloads audio and sends to OpenAI Whisper.
// ─────────────────────────────────────────────────────────────

// Speech-to-text needs its own provider: OpenAI-compatible gateways such as
// OpenRouter do not proxy /audio/transcriptions. When no transcription key
// is configured this throws a clearly-labelled error; the caller records the
// call and routes it to a human rather than losing the enquiry.
async function transcribeRecording(recordingUrl, provider = 'twilio') {
  if (!config.ai.transcription_api_key) {
    throw new Error(
      'TRANSCRIPTION_NOT_CONFIGURED: no speech-to-text key. '
      + 'Set TRANSCRIPTION_API_KEY (OpenAI) — note that OpenRouter cannot serve /audio/transcriptions.'
    );
  }

  // Download recording to temp file
  const authHeader = buildRecordingAuthHeader(provider);
  const dlResponse = await fetch(recordingUrl, { headers: authHeader });

  if (!dlResponse.ok) throw new Error(`Failed to download recording: ${dlResponse.statusText}`);

  const buffer   = Buffer.from(await dlResponse.arrayBuffer());
  const tmpPath  = path.join(os.tmpdir(), `ayuiq_call_${Date.now()}.mp3`);
  fs.writeFileSync(tmpPath, buffer);

  try {
    const { OpenAI } = require('openai');
    const client = new OpenAI({
      apiKey:  config.ai.transcription_api_key,
      baseURL: config.ai.transcription_base_url,
    });

    const response = await client.audio.transcriptions.create({
      file:  fs.createReadStream(tmpPath),
      model: config.ai.transcription_model,
      response_format: 'text',
    });

    return typeof response === 'string' ? response : response.text;
  } finally {
    try { fs.unlinkSync(tmpPath); } catch { /* clean up */ }
  }
}

function buildRecordingAuthHeader(provider) {
  if (provider === 'twilio' && config.sms?.twilio_account_sid) {
    return {
      'Authorization': 'Basic ' + Buffer.from(
        `${config.sms.twilio_account_sid}:${config.sms.twilio_auth_token}`
      ).toString('base64'),
    };
  }
  return {};
}

module.exports = { handleExotelCallback, handleTwilioCallback, transcribeRecording };
