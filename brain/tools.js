/**
 * AyuIQ Brain — Tool Definitions + SQL Builders
 *
 * Each tool has:
 *   - definition: OpenAI function-calling schema (also compatible with Anthropic tool use)
 *   - buildQuery: function that converts parameters → safe SQL + values array
 *
 * Tools available to the brain:
 *   1.  get_overview_stats       — Full KPI dashboard snapshot
 *   2.  query_cases              — Filter/list/count cases
 *   3.  group_cases_by           — Cases grouped by any dimension
 *   4.  query_patients           — Search and list patients
 *   5.  query_revenue            — Payment totals, trends
 *   6.  query_ai_performance     — Draft stats, confidence, autonomy
 *   7.  query_messages           — Message volume and sentiment
 *   8.  get_patient_journey      — Full timeline for one case
 *   9.  calculate_funnel         — Inquiry→Booking→Treatment→Discharge funnel
 *   10. query_learned_patterns   — What the AI has learned
 */

// ─────────────────────────────────────────────────────────────
// TOOL DEFINITIONS (OpenAI / Anthropic compatible)
// ─────────────────────────────────────────────────────────────

const TOOL_DEFINITIONS = [
  {
    name: 'get_overview_stats',
    description: 'Get a complete KPI summary of the hospital including case counts by status, total revenue, AI performance metrics, message sentiment breakdown, and channel distribution. Use this for general "how are we doing?" or "give me a summary" questions.',
    parameters: {
      type: 'object',
      properties: {
        period_days: {
          type: 'integer',
          description: 'Number of past days to include in time-based metrics. Default 30. Use 7 for this week, 30 for this month, 90 for this quarter.',
          default: 30,
        },
      },
      required: [],
    },
  },

  {
    name: 'query_cases',
    description: 'Search, filter, and count patient cases. Use for questions like: "how many bookings this month?", "show me high priority cases", "patients from Germany", "cases on WhatsApp", "cases with SLA breaches".',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'array',
          items: { type: 'string', enum: ['new_inquiry','follow_up','booking','pre_arrival','treatment_stay','discharged','cancelled','closed'] },
          description: 'Filter by one or more case statuses.',
        },
        priority: {
          type: 'array',
          items: { type: 'string', enum: ['HIGH','MEDIUM','NORMAL','LOW'] },
          description: 'Filter by priority level.',
        },
        channel: {
          type: 'string',
          enum: ['whatsapp','email','instagram','sms','voice','website'],
          description: 'Filter by the channel the patient used.',
        },
        country: {
          type: 'string',
          description: 'ISO country code (e.g. DE, GB, US, AE, JP) or full country name.',
        },
        sla_breached: {
          type: 'boolean',
          description: 'Set true to return only SLA-breached cases.',
        },
        date_from: {
          type: 'string',
          description: 'Start date filter (ISO format: YYYY-MM-DD).',
        },
        date_to: {
          type: 'string',
          description: 'End date filter (ISO format: YYYY-MM-DD).',
        },
        search: {
          type: 'string',
          description: 'Search by patient name or health condition.',
        },
        limit: {
          type: 'integer',
          description: 'Max rows to return. Default 20, max 100.',
          default: 20,
        },
        count_only: {
          type: 'boolean',
          description: 'Set true to return just a count instead of the full list.',
          default: false,
        },
      },
      required: [],
    },
  },

  {
    name: 'group_cases_by',
    description: 'Count cases grouped by a dimension. Use for questions like "how many cases per country?", "cases by channel", "cases by status", "monthly case trend", "weekly breakdown".',
    parameters: {
      type: 'object',
      properties: {
        group_by: {
          type: 'string',
          enum: ['status', 'channel', 'priority', 'country', 'day', 'week', 'month'],
          description: 'The dimension to group by.',
        },
        date_from: { type: 'string', description: 'Start date (YYYY-MM-DD).' },
        date_to:   { type: 'string', description: 'End date (YYYY-MM-DD).' },
        status:    { type: 'string', description: 'Optional: filter to one status before grouping.' },
      },
      required: ['group_by'],
    },
  },

  {
    name: 'query_patients',
    description: 'Search and list patients. Use for questions like "who are our patients from Japan?", "patients with diabetes", "show me recent patients", "how many patients do we have?".',
    parameters: {
      type: 'object',
      properties: {
        country: {
          type: 'string',
          description: 'Country code or name.',
        },
        name_search: {
          type: 'string',
          description: 'Partial name search.',
        },
        condition_search: {
          type: 'string',
          description: 'Search in health condition field (e.g. diabetes, back pain, psoriasis).',
        },
        date_from: { type: 'string', description: 'Registered after this date.' },
        date_to:   { type: 'string', description: 'Registered before this date.' },
        limit:     { type: 'integer', default: 20 },
        count_only:{ type: 'boolean', default: false },
      },
      required: [],
    },
  },

  {
    name: 'query_revenue',
    description: 'Get payment and revenue data. Use for questions like "how much revenue this month?", "total collections", "pending payments", "average payment per patient", "monthly revenue trend".',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'verified', 'failed', 'refunded', 'all'],
          description: 'Filter by payment status. Default: all.',
          default: 'all',
        },
        date_from: { type: 'string', description: 'Start date (YYYY-MM-DD).' },
        date_to:   { type: 'string', description: 'End date (YYYY-MM-DD).' },
        group_by: {
          type: 'string',
          enum: ['day', 'week', 'month', 'payment_method', 'country', 'none'],
          description: 'Group revenue by this dimension. Use none for a single total.',
          default: 'none',
        },
      },
      required: [],
    },
  },

  {
    name: 'query_ai_performance',
    description: 'Get AI draft and autonomy performance metrics. Use for questions like "how is the AI performing?", "what is the auto-send rate?", "average confidence score", "how many messages did AI handle?", "escalation rate".',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Start date (YYYY-MM-DD).' },
        date_to:   { type: 'string', description: 'End date (YYYY-MM-DD).' },
        group_by: {
          type: 'string',
          enum: ['day', 'week', 'month', 'none'],
          description: 'Group stats by this time period. Use none for summary totals.',
          default: 'none',
        },
      },
      required: [],
    },
  },

  {
    name: 'query_messages',
    description: 'Analyse message volume and sentiment. Use for questions like "how many messages this week?", "how many distressed patients?", "message breakdown by channel", "sentiment analysis", "angry patients".',
    parameters: {
      type: 'object',
      properties: {
        sentiment: {
          type: 'string',
          enum: ['positive', 'neutral', 'concerned', 'distressed', 'angry', 'all'],
          description: 'Filter by sentiment label.',
          default: 'all',
        },
        channel: {
          type: 'string',
          enum: ['whatsapp', 'email', 'instagram', 'sms', 'voice', 'website', 'all'],
          default: 'all',
        },
        sender_type: {
          type: 'string',
          enum: ['PATIENT', 'AGENT', 'all'],
          description: 'Filter by who sent the message.',
          default: 'all',
        },
        date_from: { type: 'string' },
        date_to:   { type: 'string' },
        group_by: {
          type: 'string',
          enum: ['channel', 'sentiment', 'day', 'week', 'none'],
          default: 'none',
        },
      },
      required: [],
    },
  },

  {
    name: 'get_patient_journey',
    description: 'Get the complete history and timeline of a specific patient or case: all messages, AI drafts, payments. Use when asked about a specific patient by name or case ID.',
    parameters: {
      type: 'object',
      properties: {
        case_id: {
          type: 'string',
          description: 'The case UUID. Use this if you have it.',
        },
        patient_name: {
          type: 'string',
          description: 'Patient name to look up. Will find their most recent case.',
        },
      },
      required: [],
    },
  },

  {
    name: 'calculate_funnel',
    description: 'Calculate the patient conversion funnel: how many inquiries became bookings, how many bookings became treatment stays, how many were discharged. Shows conversion rates at each stage. Use for "conversion rate", "funnel", "how many inquiries convert?".',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Start of the period to analyse (YYYY-MM-DD).' },
        date_to:   { type: 'string', description: 'End of the period (YYYY-MM-DD).' },
      },
      required: [],
    },
  },

  {
    name: 'query_learned_patterns',
    description: 'Show what the AI has learned from staff corrections. Use for questions like "what has the AI learned?", "what patterns does the AI know?", "how has the AI improved?".',
    parameters: {
      type: 'object',
      properties: {
        active_only: {
          type: 'boolean',
          description: 'If true, return only patterns currently being used by the AI.',
          default: false,
        },
      },
      required: [],
    },
  },
];

// ─────────────────────────────────────────────────────────────
// SQL BUILDERS
// Each function returns { sql, values } ready for db.query()
// tenantId is always injected as $1
// ─────────────────────────────────────────────────────────────

function buildOverviewQuery(tenantId, periodDays = 30) {
  return [
    {
      label: 'cases',
      sql: `
        SELECT
          COUNT(*)                                                  AS total,
          COUNT(*) FILTER (WHERE status = 'new_inquiry')           AS new_inquiries,
          COUNT(*) FILTER (WHERE status = 'follow_up')             AS follow_ups,
          COUNT(*) FILTER (WHERE status = 'booking')               AS bookings,
          COUNT(*) FILTER (WHERE status = 'pre_arrival')           AS pre_arrivals,
          COUNT(*) FILTER (WHERE status = 'treatment_stay')        AS active_patients,
          COUNT(*) FILTER (WHERE status = 'discharged')            AS discharged,
          COUNT(*) FILTER (WHERE status = 'cancelled')             AS cancelled,
          COUNT(*) FILTER (WHERE sla_breached = TRUE)              AS sla_breaches,
          COUNT(*) FILTER (WHERE created_at > NOW() - ($2 || ' days')::INTERVAL) AS period_cases
        FROM cases WHERE tenant_id = $1
      `,
      values: [tenantId, String(periodDays)],
    },
    {
      label: 'revenue',
      sql: `
        SELECT
          COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'verified'), 0)           AS total_verified,
          COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'pending'), 0)            AS total_pending,
          COUNT(*) FILTER (WHERE p.status = 'verified')                             AS verified_count,
          COUNT(*) FILTER (WHERE p.status = 'pending')                              AS pending_count,
          AVG(p.amount) FILTER (WHERE p.status = 'verified')                        AS avg_per_patient
        FROM payments p
        JOIN cases c ON c.id = p.case_id
        WHERE c.tenant_id = $1
          AND p.created_at > NOW() - ($2 || ' days')::INTERVAL
      `,
      values: [tenantId, String(periodDays)],
    },
    {
      label: 'ai',
      sql: `
        SELECT
          COUNT(*)                                                          AS total_drafts,
          COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send')              AS auto_sent,
          COUNT(*) FILTER (WHERE autonomy_tier = 'suggest')                AS suggested,
          COUNT(*) FILTER (WHERE autonomy_tier = 'escalate')               AS escalated,
          COUNT(*) FILTER (WHERE status = 'APPROVED')                      AS approved,
          COUNT(*) FILTER (WHERE status = 'REJECTED')                      AS rejected,
          ROUND(AVG(confidence_score)::numeric, 1)                         AS avg_confidence
        FROM draft_replies
        WHERE tenant_id = $1
          AND created_at > NOW() - ($2 || ' days')::INTERVAL
      `,
      values: [tenantId, String(periodDays)],
    },
    {
      label: 'messages',
      sql: `
        SELECT
          COUNT(*) FILTER (WHERE sender_type = 'PATIENT')                  AS patient_messages,
          COUNT(*) FILTER (WHERE sender_type = 'AGENT')                    AS agent_messages,
          COUNT(*) FILTER (WHERE sentiment_label = 'distressed')           AS distressed,
          COUNT(*) FILTER (WHERE sentiment_label = 'angry')                AS angry,
          COUNT(*) FILTER (WHERE sentiment_label = 'positive')             AS positive
        FROM messages
        WHERE tenant_id = $1
          AND created_at > NOW() - ($2 || ' days')::INTERVAL
      `,
      values: [tenantId, String(periodDays)],
    },
    {
      label: 'channels',
      sql: `
        SELECT channel, COUNT(*) AS case_count
        FROM cases WHERE tenant_id = $1
        GROUP BY channel ORDER BY case_count DESC
      `,
      values: [tenantId],
    },
  ];
}

function buildCasesQuery(tenantId, params = {}) {
  const { status, priority, channel, country, sla_breached, date_from, date_to, search, limit = 20, count_only = false } = params;
  const conditions = ['c.tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (status?.length)    { conditions.push(`c.status = ANY($${idx})`);               values.push(status); idx++; }
  if (priority?.length)  { conditions.push(`c.priority = ANY($${idx})`);             values.push(priority); idx++; }
  if (channel)           { conditions.push(`c.channel = $${idx}`);                   values.push(channel); idx++; }
  if (country)           { conditions.push(`(p.country ILIKE $${idx} OR p.country = $${idx})`); values.push(country); idx++; }
  if (sla_breached != null) { conditions.push(`c.sla_breached = $${idx}`);           values.push(sla_breached); idx++; }
  if (date_from)         { conditions.push(`c.created_at >= $${idx}`);               values.push(date_from); idx++; }
  if (date_to)           { conditions.push(`c.created_at <= $${idx}`);               values.push(date_to); idx++; }
  if (search)            { conditions.push(`(p.name ILIKE $${idx} OR c.health_condition ILIKE $${idx})`); values.push(`%${search}%`); idx++; }

  const where = conditions.join(' AND ');

  if (count_only) {
    return {
      sql: `SELECT COUNT(*) AS total FROM cases c JOIN patients p ON p.id = c.patient_id WHERE ${where}`,
      values,
    };
  }

  return {
    sql: `
      SELECT
        c.id, c.status, c.priority, c.channel, c.health_condition,
        c.sla_breached, c.created_at, c.updated_at,
        p.name AS patient_name, p.country, p.city, p.age
      FROM cases c
      JOIN patients p ON p.id = c.patient_id
      WHERE ${where}
      ORDER BY c.created_at DESC
      LIMIT $${idx}
    `,
    values: [...values, Math.min(limit, 100)],
  };
}

function buildGroupCasesQuery(tenantId, params = {}) {
  const { group_by, date_from, date_to, status } = params;
  const conditions = ['c.tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (date_from) { conditions.push(`c.created_at >= $${idx}`); values.push(date_from); idx++; }
  if (date_to)   { conditions.push(`c.created_at <= $${idx}`); values.push(date_to);   idx++; }
  if (status)    { conditions.push(`c.status = $${idx}`);       values.push(status);    idx++; }

  const where = conditions.join(' AND ');

  const groupExpressions = {
    status:  'c.status',
    channel: 'c.channel',
    priority:'c.priority',
    country: 'p.country',
    day:     "DATE_TRUNC('day', c.created_at)",
    week:    "DATE_TRUNC('week', c.created_at)",
    month:   "DATE_TRUNC('month', c.created_at)",
  };

  const groupExpr = groupExpressions[group_by] || 'c.status';

  return {
    sql: `
      SELECT ${groupExpr} AS group_value, COUNT(*) AS count
      FROM cases c
      JOIN patients p ON p.id = c.patient_id
      WHERE ${where}
      GROUP BY ${groupExpr}
      ORDER BY count DESC
    `,
    values,
  };
}

function buildPatientsQuery(tenantId, params = {}) {
  const { country, name_search, condition_search, date_from, date_to, limit = 20, count_only = false } = params;
  const conditions = ['p.tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (country)          { conditions.push(`(p.country ILIKE $${idx} OR p.country = $${idx})`); values.push(country); idx++; }
  if (name_search)      { conditions.push(`p.name ILIKE $${idx}`);         values.push(`%${name_search}%`); idx++; }
  if (condition_search) {
    conditions.push(`EXISTS (SELECT 1 FROM cases cc WHERE cc.patient_id = p.id AND cc.health_condition ILIKE $${idx})`);
    values.push(`%${condition_search}%`); idx++;
  }
  if (date_from)        { conditions.push(`p.created_at >= $${idx}`);       values.push(date_from); idx++; }
  if (date_to)          { conditions.push(`p.created_at <= $${idx}`);       values.push(date_to);   idx++; }

  const where = conditions.join(' AND ');

  if (count_only) {
    return { sql: `SELECT COUNT(*) AS total FROM patients p WHERE ${where}`, values };
  }

  return {
    sql: `
      SELECT
        p.id, p.name, p.country, p.city, p.age, p.gender,
        p.created_at AS first_contact,
        (SELECT c.status FROM cases c WHERE c.patient_id = p.id ORDER BY c.created_at DESC LIMIT 1) AS latest_case_status,
        (SELECT c.health_condition FROM cases c WHERE c.patient_id = p.id ORDER BY c.created_at DESC LIMIT 1) AS health_condition,
        (SELECT COUNT(*) FROM cases c WHERE c.patient_id = p.id) AS total_cases
      FROM patients p
      WHERE ${where}
      ORDER BY p.created_at DESC
      LIMIT $${idx}
    `,
    values: [...values, Math.min(limit, 100)],
  };
}

function buildRevenueQuery(tenantId, params = {}) {
  const { status = 'all', date_from, date_to, group_by = 'none' } = params;
  const conditions = ['c.tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (status !== 'all') { conditions.push(`p.status = $${idx}`);    values.push(status);    idx++; }
  if (date_from)        { conditions.push(`p.created_at >= $${idx}`); values.push(date_from); idx++; }
  if (date_to)          { conditions.push(`p.created_at <= $${idx}`); values.push(date_to);   idx++; }

  const where = conditions.join(' AND ');

  if (group_by === 'none') {
    return {
      sql: `
        SELECT
          COALESCE(SUM(p.amount), 0) AS total_amount,
          COUNT(*) AS payment_count,
          COUNT(DISTINCT p.case_id) AS unique_patients,
          AVG(p.amount) AS avg_amount,
          MIN(p.amount) AS min_amount,
          MAX(p.amount) AS max_amount,
          p.currency
        FROM payments p
        JOIN cases c ON c.id = p.case_id
        WHERE ${where}
        GROUP BY p.currency
      `,
      values,
    };
  }

  const groupExpressions = {
    day:            "DATE_TRUNC('day', p.created_at)",
    week:           "DATE_TRUNC('week', p.created_at)",
    month:          "DATE_TRUNC('month', p.created_at)",
    payment_method: 'p.payment_method',
    country:        'pat.country',
  };

  const extraJoin = group_by === 'country' ? 'JOIN patients pat ON pat.id = c.patient_id' : '';
  const groupExpr = groupExpressions[group_by] || "DATE_TRUNC('month', p.created_at)";

  return {
    sql: `
      SELECT
        ${groupExpr} AS group_value,
        COALESCE(SUM(p.amount), 0) AS total_amount,
        COUNT(*) AS payment_count,
        AVG(p.amount) AS avg_amount
      FROM payments p
      JOIN cases c ON c.id = p.case_id
      ${extraJoin}
      WHERE ${where}
      GROUP BY ${groupExpr}
      ORDER BY group_value
    `,
    values,
  };
}

function buildAIPerformanceQuery(tenantId, params = {}) {
  const { date_from, date_to, group_by = 'none' } = params;
  const conditions = ['tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (date_from) { conditions.push(`created_at >= $${idx}`); values.push(date_from); idx++; }
  if (date_to)   { conditions.push(`created_at <= $${idx}`); values.push(date_to);   idx++; }

  const where = conditions.join(' AND ');

  if (group_by === 'none') {
    return {
      sql: `
        SELECT
          COUNT(*)                                                AS total_drafts,
          COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send')    AS auto_sent,
          COUNT(*) FILTER (WHERE autonomy_tier = 'suggest')      AS suggested,
          COUNT(*) FILTER (WHERE autonomy_tier = 'escalate')     AS escalated,
          COUNT(*) FILTER (WHERE status = 'APPROVED')            AS approved_by_staff,
          COUNT(*) FILTER (WHERE status = 'REJECTED')            AS rejected_by_staff,
          COUNT(*) FILTER (WHERE status = 'AUTO_SENT')           AS auto_sent_confirmed,
          ROUND(AVG(confidence_score)::numeric, 1)               AS avg_confidence,
          ROUND(MIN(confidence_score)::numeric, 1)               AS min_confidence,
          ROUND(MAX(confidence_score)::numeric, 1)               AS max_confidence
        FROM draft_replies WHERE ${where}
      `,
      values,
    };
  }

  const groupExpr = group_by === 'day'   ? "DATE_TRUNC('day', created_at)"
                  : group_by === 'week'  ? "DATE_TRUNC('week', created_at)"
                  : "DATE_TRUNC('month', created_at)";

  return {
    sql: `
      SELECT
        ${groupExpr} AS period,
        COUNT(*) AS total_drafts,
        COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send') AS auto_sent,
        ROUND(AVG(confidence_score)::numeric, 1) AS avg_confidence
      FROM draft_replies WHERE ${where}
      GROUP BY ${groupExpr} ORDER BY period
    `,
    values,
  };
}

function buildMessagesQuery(tenantId, params = {}) {
  const { sentiment = 'all', channel = 'all', sender_type = 'all', date_from, date_to, group_by = 'none' } = params;
  const conditions = ['tenant_id = $1'];
  const values = [tenantId];
  let idx = 2;

  if (sentiment !== 'all')    { conditions.push(`sentiment_label = $${idx}`); values.push(sentiment);   idx++; }
  if (channel !== 'all')      { conditions.push(`channel = $${idx}`);          values.push(channel);     idx++; }
  if (sender_type !== 'all')  { conditions.push(`sender_type = $${idx}`);      values.push(sender_type); idx++; }
  if (date_from)              { conditions.push(`created_at >= $${idx}`);       values.push(date_from);   idx++; }
  if (date_to)                { conditions.push(`created_at <= $${idx}`);       values.push(date_to);     idx++; }

  const where = conditions.join(' AND ');

  if (group_by === 'none') {
    return {
      sql: `
        SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE sender_type = 'PATIENT') AS patient_messages,
          COUNT(*) FILTER (WHERE sender_type = 'AGENT')   AS agent_messages,
          COUNT(*) FILTER (WHERE sentiment_label = 'positive')   AS positive,
          COUNT(*) FILTER (WHERE sentiment_label = 'neutral')    AS neutral,
          COUNT(*) FILTER (WHERE sentiment_label = 'concerned')  AS concerned,
          COUNT(*) FILTER (WHERE sentiment_label = 'distressed') AS distressed,
          COUNT(*) FILTER (WHERE sentiment_label = 'angry')      AS angry
        FROM messages WHERE ${where}
      `,
      values,
    };
  }

  const groupExpressions = {
    channel:   'channel',
    sentiment: 'sentiment_label',
    day:       "DATE_TRUNC('day', created_at)",
    week:      "DATE_TRUNC('week', created_at)",
  };

  const groupExpr = groupExpressions[group_by] || 'channel';

  return {
    sql: `
      SELECT ${groupExpr} AS group_value, COUNT(*) AS count
      FROM messages WHERE ${where}
      GROUP BY ${groupExpr} ORDER BY count DESC
    `,
    values,
  };
}

function buildPatientJourneyQuery(tenantId, params = {}) {
  const { case_id, patient_name } = params;

  if (case_id) {
    return {
      sql: `
        SELECT
          'message' AS type, sender_type AS actor,
          LEFT(content, 200) AS detail, channel, sentiment_label, created_at
        FROM messages WHERE case_id = $1
        UNION ALL
        SELECT
          'draft' AS type, 'AI' AS actor,
          LEFT(ai_generated_content, 200) AS detail,
          autonomy_tier AS channel,
          CONCAT(autonomy_tier, ' — ', ROUND(confidence_score::numeric,0), '% confidence') AS sentiment_label,
          created_at
        FROM draft_replies WHERE case_id = $1
        UNION ALL
        SELECT
          'payment' AS type, 'PATIENT' AS actor,
          CONCAT(amount::text, ' ', currency, ' — ', status) AS detail,
          payment_method AS channel, status AS sentiment_label, created_at
        FROM payments WHERE case_id = $1
        ORDER BY created_at ASC
      `,
      values: [case_id],
    };
  }

  if (patient_name) {
    return {
      sql: `
        SELECT
          c.id AS case_id, c.status, c.channel, c.health_condition, c.priority,
          c.created_at, c.updated_at,
          p.name AS patient_name, p.country,
          (SELECT COUNT(*) FROM messages m WHERE m.case_id = c.id) AS message_count,
          (SELECT COUNT(*) FROM payments py WHERE py.case_id = c.id AND py.status = 'verified') AS payments_verified
        FROM cases c
        JOIN patients p ON p.id = c.patient_id
        WHERE c.tenant_id = $1
          AND p.name ILIKE $2
        ORDER BY c.created_at DESC LIMIT 5
      `,
      values: [tenantId, `%${patient_name}%`],
    };
  }

  return null;
}

function buildFunnelQuery(tenantId, params = {}) {
  const { date_from, date_to } = params;
  const conditions = ["tenant_id = $1"];
  const values = [tenantId];
  let idx = 2;

  if (date_from) { conditions.push(`created_at >= $${idx}`); values.push(date_from); idx++; }
  if (date_to)   { conditions.push(`created_at <= $${idx}`); values.push(date_to);   idx++; }

  const where = conditions.join(' AND ');

  return {
    sql: `
      SELECT
        COUNT(*) FILTER (WHERE status IN ('new_inquiry','follow_up','booking','pre_arrival','treatment_stay','discharged')) AS total_inquiries,
        COUNT(*) FILTER (WHERE status IN ('booking','pre_arrival','treatment_stay','discharged'))                           AS reached_booking,
        COUNT(*) FILTER (WHERE status IN ('pre_arrival','treatment_stay','discharged'))                                     AS confirmed_arrival,
        COUNT(*) FILTER (WHERE status IN ('treatment_stay','discharged'))                                                   AS started_treatment,
        COUNT(*) FILTER (WHERE status = 'discharged')                                                                       AS successfully_discharged,
        COUNT(*) FILTER (WHERE status = 'cancelled')                                                                        AS cancelled
      FROM cases WHERE ${where}
    `,
    values,
  };
}

function buildLearnedPatternsQuery(tenantId, params = {}) {
  const { active_only = false } = params;
  return {
    sql: `
      SELECT
        pattern_key, description, instruction,
        applies_to_countries, applies_to_intents,
        occurrence_count, is_active, created_at
      FROM learned_patterns
      WHERE tenant_id = $1
        ${active_only ? 'AND is_active = TRUE' : ''}
      ORDER BY occurrence_count DESC
    `,
    values: [tenantId],
  };
}

// ─────────────────────────────────────────────────────────────
// QUERY ROUTER — maps tool name to SQL builder function
// ─────────────────────────────────────────────────────────────

function buildQuery(toolName, tenantId, params) {
  switch (toolName) {
    case 'get_overview_stats':     return buildOverviewQuery(tenantId, params.period_days);
    case 'query_cases':            return buildCasesQuery(tenantId, params);
    case 'group_cases_by':         return buildGroupCasesQuery(tenantId, params);
    case 'query_patients':         return buildPatientsQuery(tenantId, params);
    case 'query_revenue':          return buildRevenueQuery(tenantId, params);
    case 'query_ai_performance':   return buildAIPerformanceQuery(tenantId, params);
    case 'query_messages':         return buildMessagesQuery(tenantId, params);
    case 'get_patient_journey':    return buildPatientJourneyQuery(tenantId, params);
    case 'calculate_funnel':       return buildFunnelQuery(tenantId, params);
    case 'query_learned_patterns': return buildLearnedPatternsQuery(tenantId, params);
    default: return null;
  }
}

module.exports = { TOOL_DEFINITIONS, buildQuery };
