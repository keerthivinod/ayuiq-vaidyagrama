/**
 * Internal Team Notification System
 * Handles all notifications to VG staff: medical team, accounts, reception, admissions.
 * Per SOP: upcoming arrivals, payment confirmations, medical reports, rate & advance info.
 */

const { logger } = require('./utils/logger');

// ============================================================
// NOTIFICATION TYPES
// ============================================================

const NOTIFICATION_TYPES = {
  NEW_INQUIRY: 'new_inquiry',
  SLA_BREACH: 'sla_breach',
  PAYMENT_DETECTED: 'payment_detected',
  PAYMENT_VERIFIED: 'payment_verified',
  BOOKING_CONFIRMED: 'booking_confirmed',
  UPCOMING_ARRIVAL: 'upcoming_arrival',
  TAXI_REQUIRED: 'taxi_required',
  PATIENT_ARRIVED: 'patient_arrived',
  RATE_ADVANCE_INFO: 'rate_advance_info',
  MEDICAL_REPORTS: 'medical_reports',
  DISCHARGE: 'discharge',
  FOLLOWUP_DUE: 'followup_due',
  CONSULTATION_SCHEDULED: 'consultation_scheduled',
  DRAFT_READY: 'draft_ready',
};

// ============================================================
// ROLE ROUTING — which team gets which notification
// ============================================================

const ROLE_ROUTING = {
  [NOTIFICATION_TYPES.NEW_INQUIRY]: ['admissions'],
  [NOTIFICATION_TYPES.SLA_BREACH]: ['admissions', 'admin'],
  [NOTIFICATION_TYPES.PAYMENT_DETECTED]: ['accounts', 'admissions'],
  [NOTIFICATION_TYPES.PAYMENT_VERIFIED]: ['accounts', 'admissions'],
  [NOTIFICATION_TYPES.BOOKING_CONFIRMED]: ['admissions', 'reception', 'medical'],
  [NOTIFICATION_TYPES.UPCOMING_ARRIVAL]: ['reception', 'medical', 'admissions', 'admin'],
  [NOTIFICATION_TYPES.TAXI_REQUIRED]: ['reception'],
  [NOTIFICATION_TYPES.PATIENT_ARRIVED]: ['reception', 'medical', 'admissions'],
  [NOTIFICATION_TYPES.RATE_ADVANCE_INFO]: ['medical_director', 'accounts'],
  [NOTIFICATION_TYPES.MEDICAL_REPORTS]: ['medical'],
  [NOTIFICATION_TYPES.DISCHARGE]: ['admissions', 'accounts', 'medical'],
  [NOTIFICATION_TYPES.FOLLOWUP_DUE]: ['admissions'],
  [NOTIFICATION_TYPES.CONSULTATION_SCHEDULED]: ['medical', 'admissions'],
  [NOTIFICATION_TYPES.DRAFT_READY]: ['admissions'],
};

// ============================================================
// CREATE NOTIFICATION
// ============================================================

async function createNotification(db, type, title, body, caseId = null) {
  if (!db) return;

  const roles = ROLE_ROUTING[type] || ['admissions'];

  try {
    for (const role of roles) {
      await db.query(
        `INSERT INTO team_notifications (recipient_role, notification_type, title, body, case_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [role, type, title, body, caseId]
      );
    }
  } catch (err) {
    logger.warn('Failed to create notification', { error: err.message });
  }
}

// ============================================================
// SOP: "Rate and Advance Info" email content builder
// ============================================================

function buildRateAdvanceInfo(patientData) {
  const {
    name, room_number, arrival_request_date, expected_discharge_date,
    rate_per_day, advance_amount, advance_date, advance_mode,
    discount_notes, special_payment_instructions, insurance_details,
  } = patientData;

  return `
RATE AND ADVANCE INFORMATION
=============================
Patient Name: ${name || 'N/A'}
Room Number: ${room_number || 'To be assigned'}
Date of Admission: ${arrival_request_date || 'N/A'}
Expected Date of Discharge: ${expected_discharge_date || 'N/A'}
Suggested Rate Per Day: ${rate_per_day ? `₹${rate_per_day}` : 'To be confirmed'}
Advance Payment: ${advance_amount ? `₹${advance_amount} (${advance_mode || 'N/A'} on ${advance_date || 'N/A'})` : 'None recorded'}
Discount / Special Requests: ${discount_notes || 'None'}
Special Payment Instructions: ${special_payment_instructions || 'None'}
Insurance Requirements: ${insurance_details || 'None'}
  `.trim();
}

// ============================================================
// SOP: Upcoming Arrivals notification builder
// ============================================================

function buildUpcomingArrivalNotice(arrivals) {
  if (!arrivals || arrivals.length === 0) return 'No upcoming arrivals.';

  let notice = '🏥 UPCOMING ARRIVALS — Tomorrow\n================================\n\n';
  arrivals.forEach((a, i) => {
    notice += `${i + 1}. ${a.name} (${a.country || 'N/A'})\n`;
    notice += `   Room: ${a.room_number || 'TBD'} | Flight: ${a.flight_number || 'N/A'}\n`;
    notice += `   Arrival: ${a.arrival_datetime || 'N/A'}\n`;
    notice += `   Taxi: ${a.taxi_status || 'Not arranged'}\n\n`;
  });

  return notice;
}

// ============================================================
// SLA BREACH CHECKER
// ============================================================

async function checkSLABreaches(db) {
  if (!db) return [];

  const slaHours = parseInt(process.env.SLA_RESPONSE_HOURS || '12');

  try {
    const result = await db.query(`
      SELECT c.id, c.created_at, p.name, p.country
      FROM cases c
      JOIN patients p ON c.patient_id = p.id
      WHERE c.first_response_at IS NULL
        AND c.sla_breached = FALSE
        AND c.status = 'new_inquiry'
        AND c.created_at < NOW() - INTERVAL '${slaHours} hours'
    `);

    for (const row of result.rows) {
      await db.query('UPDATE cases SET sla_breached = TRUE WHERE id = $1', [row.id]);
      await createNotification(
        db,
        NOTIFICATION_TYPES.SLA_BREACH,
        `⚠️ SLA Breach: ${row.name}`,
        `No response sent within ${slaHours} hours. Patient from ${row.country || 'Unknown'}. Please respond immediately.`,
        row.id
      );
    }

    return result.rows;
  } catch (err) {
    logger.error('SLA check failed', { error: err.message });
    return [];
  }
}

// ============================================================
// DAILY ARRIVAL CHECK — triggers day-before notifications per SOP
// ============================================================

async function checkUpcomingArrivals(db) {
  if (!db) return [];

  try {
    const result = await db.query(`
      SELECT c.id AS case_id, p.name, p.country, c.room_number,
             t.flight_number, t.arrival_datetime, t.status AS taxi_status
      FROM cases c
      JOIN patients p ON c.patient_id = p.id
      LEFT JOIN taxi_coordination t ON t.case_id = c.id
      WHERE c.arrival_request_date = CURRENT_DATE + INTERVAL '1 day'
        AND c.status IN ('awaiting_travel_details', 'taxi_required', 'taxi_booked')
    `);

    if (result.rows.length > 0) {
      const notice = buildUpcomingArrivalNotice(result.rows);
      await createNotification(
        db,
        NOTIFICATION_TYPES.UPCOMING_ARRIVAL,
        `🏥 ${result.rows.length} arrival(s) tomorrow`,
        notice
      );
    }

    return result.rows;
  } catch (err) {
    logger.error('Arrival check failed', { error: err.message });
    return [];
  }
}

// ============================================================
// POST-DISCHARGE FOLLOW-UP SCHEDULER
// ============================================================

async function schedulePostDischargeFollowups(db) {
  if (!db) return;

  try {
    // Welfare check 7 days after discharge
    const followupDays = parseInt(process.env.AUTO_FOLLOWUP_DAYS || '7');
    const discharged = await db.query(`
      SELECT c.id AS case_id, c.patient_id, p.name
      FROM cases c
      JOIN patients p ON c.patient_id = p.id
      WHERE c.status = 'discharged'
        AND c.updated_at < NOW() - INTERVAL '${followupDays} days'
        AND NOT EXISTS (
          SELECT 1 FROM followups f
          WHERE f.case_id = c.id AND f.followup_type = 'WELFARE_CHECK'
        )
    `);

    for (const row of discharged.rows) {
      await db.query(
        `INSERT INTO followups (case_id, patient_id, followup_type, scheduled_date, content, status)
         VALUES ($1, $2, 'WELFARE_CHECK', CURRENT_DATE, $3, 'PENDING')`,
        [row.case_id, row.patient_id, `Welfare check follow-up for ${row.name}`]
      );
      await createNotification(
        db,
        NOTIFICATION_TYPES.FOLLOWUP_DUE,
        `📬 Follow-up due: ${row.name}`,
        `Welfare check email should be sent to ${row.name} (discharged ${followupDays}+ days ago).`,
        row.case_id
      );
    }
  } catch (err) {
    logger.error('Follow-up scheduler failed', { error: err.message });
  }
}

module.exports = {
  NOTIFICATION_TYPES,
  ROLE_ROUTING,
  createNotification,
  buildRateAdvanceInfo,
  buildUpcomingArrivalNotice,
  checkSLABreaches,
  checkUpcomingArrivals,
  schedulePostDischargeFollowups,
};
