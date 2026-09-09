/**
 * AyuIQ — Medical Report PDF Parser
 *
 * Patients often attach blood tests, scans, and discharge summaries.
 * This module extracts the text, then uses GPT-4o vision/text to
 * summarise the clinically relevant findings in plain English and
 * adds them to the patient's long-term memory profile.
 *
 * Supports: PDF (via pdf-parse), JPG/PNG images (via GPT-4o vision)
 *
 * Public API:
 *   parseMedicalFile(fileBuffer, mimeType, caseId, db, tenantId)
 *     → { summary, key_findings, raw_text }
 */

const { config }   = require('../config');
const { logger, logAICall } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// PARSE MEDICAL FILE
// Main entry point. Accepts a Buffer + MIME type.
// ─────────────────────────────────────────────────────────────

async function parseMedicalFile(fileBuffer, mimeType, caseId, db, tenantId = 'default') {
  if (!require('../utils/llm_client').isChatAvailable()) {
    return { summary: 'AI not configured for file parsing', key_findings: {}, raw_text: '' };
  }

  let rawText   = '';
  let useVision = false;

  if (mimeType === 'application/pdf') {
    rawText = await extractPDFText(fileBuffer);
  } else if (mimeType.startsWith('image/')) {
    useVision = true; // Will use GPT-4o vision directly
  } else {
    return { summary: 'Unsupported file type', key_findings: {}, raw_text: '' };
  }

  // Send to GPT for medical summarisation
  const result = await summariseMedicalContent(rawText, fileBuffer, mimeType, useVision, caseId);

  // Merge findings into patient long-term memory
  if (db && caseId && Object.keys(result.key_findings).length > 0) {
    const { extractAndMergeFacts } = require('../memory/longterm');
    await extractAndMergeFacts(db, caseId, [
      { role: 'patient', content: `Medical report findings: ${result.summary}` }
    ], tenantId);
  }

  return result;
}

// ─────────────────────────────────────────────────────────────
// EXTRACT PDF TEXT
// ─────────────────────────────────────────────────────────────

async function extractPDFText(buffer) {
  try {
    const pdfParse = require('pdf-parse');
    const data = await pdfParse(buffer);
    return data.text || '';
  } catch (err) {
    logger.warn('PDF text extraction failed', { error: err.message });
    return '';
  }
}

// ─────────────────────────────────────────────────────────────
// SUMMARISE MEDICAL CONTENT via GPT-4o
// ─────────────────────────────────────────────────────────────

async function summariseMedicalContent(rawText, buffer, mimeType, useVision, caseId) {
  const { getChatClient, resolveModel } = require('../utils/llm_client');
  const client = getChatClient();
  if (!client) throw new Error('No chat LLM provider configured for medical report parsing');

  const systemPrompt = `You are a clinical data extraction assistant for an Ayurveda hospital.
A patient has shared a medical report or test result.

Extract the following in JSON:
{
  "summary": "2-3 sentence plain-English summary of the report",
  "key_findings": {
    "diagnosis": "primary diagnosis or test purpose",
    "abnormal_values": "any out-of-range results",
    "medications_listed": "any medications mentioned",
    "allergies_mentioned": "any allergies mentioned",
    "chronic_conditions": "any long-term conditions found",
    "doctor_name": "referring doctor if mentioned",
    "report_date": "date of the report if found"
  },
  "ayurveda_relevance": "brief note on how this may affect Ayurveda treatment planning"
}

Return ONLY valid JSON. Be concise. Do not diagnose — only extract what is written.`;

  const userContent = useVision
    ? [
        { type: 'text', text: 'Please analyse this medical document:' },
        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${buffer.toString('base64')}`, detail: 'high' } },
      ]
    : `Please analyse this medical report text:\n\n${rawText.slice(0, 8000)}`;

  const start = Date.now();
  const response = await client.chat.completions.create({
    model:       resolveModel('vision'),
    temperature: 0,
    max_tokens:  800,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: userContent },
    ],
  });

  logAICall({
    model:             response.model,
    prompt_tokens:     response.usage.prompt_tokens,
    completion_tokens: response.usage.completion_tokens,
    case_id:           caseId,
    purpose:           'pdf_parse',
    latency_ms:        Date.now() - start,
  });

  const raw = response.choices[0].message.content.trim()
    .replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();

  try {
    const parsed = JSON.parse(raw);
    return {
      summary:      parsed.summary || '',
      key_findings: parsed.key_findings || {},
      raw_text:     rawText,
      ayurveda_note: parsed.ayurveda_relevance || '',
    };
  } catch {
    return { summary: raw.slice(0, 500), key_findings: {}, raw_text: rawText };
  }
}

module.exports = { parseMedicalFile };
