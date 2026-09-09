/**
 * AyuIQ — Multi-Language Support
 *
 * Detects the language of an incoming patient message and
 * instructs the LLM to respond in that same language.
 *
 * Strategy:
 *   - Use lightweight heuristics first (script detection)
 *   - Fall back to GPT-4o for ambiguous cases
 *   - Store detected language in patient's long-term profile
 *   - Inject language instruction into every system prompt
 *
 * Supported languages: auto-detected, no hardcoded list.
 * The LLM handles the actual translation/response.
 *
 * Public API:
 *   detectLanguage(text)                → { language, confidence, script }
 *   buildLanguageInstruction(language)  → string (for system prompt)
 */

const { config } = require('../config');
const { logger } = require('../utils/logger');

// Script → language family map for fast heuristic detection
const SCRIPT_PATTERNS = [
  { pattern: /[\u0900-\u097F]/,     language: 'Hindi',      script: 'Devanagari' },
  { pattern: /[\u0600-\u06FF]/,     language: 'Arabic',     script: 'Arabic'     },
  { pattern: /[\u4E00-\u9FFF]/,     language: 'Chinese',    script: 'CJK'        },
  { pattern: /[\u3040-\u30FF]/,     language: 'Japanese',   script: 'Kana'       },
  { pattern: /[\uAC00-\uD7AF]/,     language: 'Korean',     script: 'Hangul'     },
  { pattern: /[\u0400-\u04FF]/,     language: 'Russian',    script: 'Cyrillic'   },
  { pattern: /[\u0370-\u03FF]/,     language: 'Greek',      script: 'Greek'      },
  { pattern: /[\u0590-\u05FF]/,     language: 'Hebrew',     script: 'Hebrew'     },
  { pattern: /[\u0E00-\u0E7F]/,     language: 'Thai',       script: 'Thai'       },
  { pattern: /[\u0D00-\u0D7F]/,     language: 'Malayalam',  script: 'Malayalam'  },
  { pattern: /[\u0C00-\u0C7F]/,     language: 'Telugu',     script: 'Telugu'     },
  { pattern: /[\u0B80-\u0BFF]/,     language: 'Tamil',      script: 'Tamil'      },
  { pattern: /[\u0A00-\u0A7F]/,     language: 'Punjabi',    script: 'Gurmukhi'   },
  { pattern: /[\u0A80-\u0AFF]/,     language: 'Gujarati',   script: 'Gujarati'   },
  { pattern: /[\u0B00-\u0B7F]/,     language: 'Odia',       script: 'Odia'       },
  { pattern: /[\u0C80-\u0CFF]/,     language: 'Kannada',    script: 'Kannada'    },
];

// Common European language patterns (Latin script)
const EUROPEAN_HINTS = {
  de: ['ich ', 'und ', 'ist ', 'das ', 'die ', 'der ', 'bitte ', 'danke ', 'hallo '],
  fr: ['je ', 'vous ', 'bonjour', 'merci', "c'est", 'est-ce', 'avec ', 'pour '],
  es: ['yo ', 'usted', 'hola ', 'gracias', '¿', 'señor', 'está ', 'para '],
  it: ['io ', 'sono ', 'ciao ', 'grazie', 'per ', 'cosa ', 'mio ', 'buon'],
  pt: ['eu ', 'você', 'obrigado', 'olá ', 'está ', 'para ', 'com '],
  nl: ['ik ', 'het ', 'een ', 'niet ', 'dag ', 'dank ', 'goed '],
  ru: ['я ', 'это ', 'что ', 'как ', 'мне ', 'нет ', 'да '],
};

const LANGUAGE_NAMES = { de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch' };

// ─────────────────────────────────────────────────────────────
// DETECT LANGUAGE
// ─────────────────────────────────────────────────────────────

async function detectLanguage(text) {
  if (!text || text.trim().length < 5) return { language: 'English', confidence: 0.5, script: 'Latin' };

  // 1. Non-Latin script detection (very high confidence)
  for (const { pattern, language, script } of SCRIPT_PATTERNS) {
    if (pattern.test(text)) return { language, confidence: 0.95, script };
  }

  // 2. Latin script European language hints
  const lower = text.toLowerCase();
  for (const [code, hints] of Object.entries(EUROPEAN_HINTS)) {
    const matches = hints.filter(h => lower.includes(h)).length;
    if (matches >= 2) {
      return { language: LANGUAGE_NAMES[code] || code, confidence: 0.80, script: 'Latin' };
    }
  }

  // 3. If text looks English already, don't call LLM
  const englishWords = ['the ', 'is ', 'are ', 'was ', 'have ', 'want ', 'need ', 'hello', 'dear '];
  const englishMatches = englishWords.filter(w => lower.includes(w)).length;
  if (englishMatches >= 3) return { language: 'English', confidence: 0.90, script: 'Latin' };

  // 4. LLM fallback for short/ambiguous messages
  if (!require('../utils/llm_client').isChatAvailable()) return { language: 'English', confidence: 0.5, script: 'Latin' };

  try {
    const { getChatClient, resolveModel } = require('../utils/llm_client');
    const client = getChatClient();
    if (!client) return { language: 'English', confidence: 0, script: 'Latin' };
    const r = await client.chat.completions.create({
      model:       resolveModel('fast'),
      temperature: 0,
      max_tokens:  20,
      messages: [{
        role: 'user',
        content: `What language is this text? Reply with ONLY the language name in English (e.g. "French"):\n${text.slice(0, 200)}`,
      }],
    });
    const lang = r.choices[0].message.content.trim().replace(/[^a-zA-Z ]/g, '');
    return { language: lang || 'English', confidence: 0.85, script: 'Latin' };
  } catch {
    return { language: 'English', confidence: 0.5, script: 'Latin' };
  }
}

// ─────────────────────────────────────────────────────────────
// BUILD LANGUAGE INSTRUCTION
// Returns the instruction to inject into the LLM system prompt.
// ─────────────────────────────────────────────────────────────

function buildLanguageInstruction(language) {
  if (!language || language === 'English') return '';

  return `[LANGUAGE INSTRUCTION]
The patient is communicating in ${language}. You MUST respond in ${language}.
Maintain the same warm, caring tone in ${language}.
If you include the sign-off, translate it appropriately for ${language}-speaking culture.
Medical terms may remain in English if there is no standard ${language} translation.`;
}

module.exports = { detectLanguage, buildLanguageInstruction };
