/**
 * Message Analysis Engine
 * Analyzes incoming patient messages for intent, entities, and structured data.
 * Used by both the n8n workflow and the Express API.
 */

// ============================================================
// INTENT PATTERNS
// ============================================================

const INTENT_PATTERNS = {
  admission_inquiry: [
    /\b(admit|admission|stay|treatment stay|come for treatment|visit|healing village)\b/i,
    /\b(panchakarma|ayurveda stay|health stay|book a stay)\b/i,
  ],
  room_availability: [
    /\b(room|accommodation|availability|available|vacancy|bed)\b/i,
    /\b(when can i come|earliest date|next opening)\b/i,
  ],
  consultation_request: [
    /\b(consult|consultation|online consult|doctor appointment|speak to a doctor)\b/i,
    /\b(zoom|google meet|video call|online session)\b/i,
  ],
  treatment_info: [
    /\b(what treatment|therapy for|do you treat|can you help with|ayurvedic cure)\b/i,
    /\b(panchakarma|abhyanga|sirodhara|virechana|vasti|nasya)\b/i,
  ],
  pricing_inquiry: [
    /\b(cost|price|fee|charge|rate|how much|affordable|budget|expense)\b/i,
    /\b(package|tariff|estimate)\b/i,
  ],
  follow_up: [
    /\b(following up|update|status|any news|heard back|response to my)\b/i,
    /\b(previous email|last message|earlier inquiry)\b/i,
  ],
  payment_confirmation: [
    /\b(paid|payment|transfer|receipt|transaction|bank reference|utr|sent money)\b/i,
    /\b(screenshot|proof of payment|confirmation)\b/i,
  ],
  travel_details: [
    /\b(flight|arrive|arriving|arrival|airport|landing|travel)\b/i,
    /\b(itinerary|boarding pass|departure|fly|train)\b/i,
  ],
  taxi_request: [
    /\b(taxi|pickup|pick up|car|transport|driver|airport transfer)\b/i,
    /\b(arrange transport|need a ride|collect me)\b/i,
  ],
  general_inquiry: [
    /\b(hello|hi|enquiry|inquiry|information|interested|learn more|tell me about)\b/i,
  ],
};

// ============================================================
// ENTITY EXTRACTION
// ============================================================

function extractEntities(text) {
  const entities = {};

  // Patient name (greeting patterns)
  const nameMatch = text.match(/(?:my name is|i am|this is|i'm)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)*)/i);
  if (nameMatch) entities.patient_name = nameMatch[1].trim();

  // Country
  const countryPatterns = /\b(india|uk|united kingdom|usa|united states|germany|france|japan|singapore|uae|dubai|australia|canada|sri lanka|malaysia|switzerland|sweden|netherlands|italy|spain|brazil|russia|china|south korea|thailand|indonesia|nepal|bangladesh|pakistan|saudi arabia|qatar|oman|bahrain|kuwait)\b/i;
  const countryMatch = text.match(countryPatterns);
  if (countryMatch) entities.country = countryMatch[1];

  // Dates (multiple formats)
  const datePatterns = [
    /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/,
    /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{2,4})\b/i,
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s*(\d{2,4})\b/i,
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})\b/i,
  ];
  for (const pattern of datePatterns) {
    const match = text.match(pattern);
    if (match) {
      entities.arrival_date_raw = match[0];
      break;
    }
  }

  // Duration
  const durationMatch = text.match(/(\d+)\s*(?:days?|weeks?|nights?)/i);
  if (durationMatch) {
    let days = parseInt(durationMatch[1]);
    if (/weeks?/i.test(durationMatch[0])) days *= 7;
    entities.stay_duration_days = days;
  }

  // Health conditions
  const conditionPatterns = /\b(back pain|joint pain|arthritis|psoriasis|eczema|diabetes|stress|burnout|sinusitis|allergy|weight|obesity|sciatica|neck pain|cervical|hepatitis|cancer|prenatal|postnatal|anti[- ]?aging|rejuvenation|skin condition|dermatitis|digestion|immunity|haemorrhoids|hemorrhoids)\b/i;
  const condMatch = text.match(conditionPatterns);
  if (condMatch) entities.health_condition = condMatch[1];

  // Phone number
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s\-]?)?\(?\d{3}\)?[\s\-]?\d{3}[\s\-]?\d{4,}/);
  if (phoneMatch) entities.phone = phoneMatch[0].trim();

  // Email
  const emailMatch = text.match(/[\w.\-+]+@[\w.\-]+\.\w{2,}/i);
  if (emailMatch) entities.email = emailMatch[0];

  // Travel companions
  const companionMatch = text.match(/(?:with|accompanied by|bringing)\s+(my\s+)?(wife|husband|spouse|partner|mother|father|daughter|son|friend|family|parent)/i);
  if (companionMatch) entities.travel_companions = companionMatch[0];

  // Flight number
  const flightMatch = text.match(/\b([A-Z]{2}\d{3,4}|[A-Z]{3}\d{2,4})\b/);
  if (flightMatch) entities.flight_number = flightMatch[1];

  // Payment reference / UTR
  const utrMatch = text.match(/\b[A-Z0-9]{12,22}\b/g);
  if (utrMatch) entities.transaction_ref = utrMatch[0];

  // Age
  const ageMatch = text.match(/\b(\d{1,3})\s*(?:years?\s*old|yrs?\s*old|yo)\b/i);
  if (ageMatch) entities.age = parseInt(ageMatch[1]);

  return entities;
}

// ============================================================
// INTENT DETECTION
// ============================================================

function detectIntents(text) {
  const detected = [];

  for (const [intent, patterns] of Object.entries(INTENT_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        detected.push(intent);
        break;
      }
    }
  }

  if (detected.length === 0) {
    detected.push('general_inquiry');
  }

  return [...new Set(detected)];
}

// ============================================================
// MAIN ANALYSIS FUNCTION
// ============================================================

function analyzeMessage(messageContent, attachments = []) {
  const text = messageContent || '';
  const intents = detectIntents(text);
  const entities = extractEntities(text);

  // Check for payment signals (reuses payment_detection logic)
  const paymentKeywords = ['payment', 'receipt', 'transfer', 'screenshot', 'transaction', 'confirmed', 'sent money', 'paid', 'bank reference', 'utr', 'paypal', 'paypal receipt'];
  const paymentMatches = paymentKeywords.filter(kw => text.toLowerCase().includes(kw));
  const hasAttachment = attachments && attachments.length > 0;

  let paymentConfidence = 0;
  if (paymentMatches.length > 0) paymentConfidence += paymentMatches.length * 0.2;
  if (hasAttachment) paymentConfidence += 0.5;
  if (entities.transaction_ref) paymentConfidence += 0.3;

  const paymentDetected = paymentConfidence > 0.4;

  return {
    intents,
    entities,
    payment: {
      detected: paymentDetected,
      confidence: Math.min(paymentConfidence, 1.0),
      reference: entities.transaction_ref || null,
      staff_review_needed: paymentDetected && paymentConfidence < 0.8,
    },
    has_attachments: hasAttachment,
    timestamp: new Date().toISOString(),
  };
}

module.exports = { analyzeMessage, detectIntents, extractEntities };
