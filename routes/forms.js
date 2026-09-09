/**
 * AyuIQ — Patient Forms Routes
 * Initial Form, Pre-arrival Form, C-Form, Check-in Form
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // SUBMIT FORM (creates or updates any form type)
  // ═══════════════════════════════════════════════════════════=

  router.post('/', authenticate, authorise('forms:write'), async (req, res) => {
    const { form_type, case_id, patient_id, form_data, photo, signature } = req.body;

    if (!form_type || !case_id) {
      return res.status(400).json({ error: 'form_type and case_id are required' });
    }

    const validTypes = ['initial', 'pre_arrival', 'c_form', 'checkin'];
    if (!validTypes.includes(form_type)) {
      return res.status(400).json({ error: 'Invalid form_type. Must be: initial, pre_arrival, c_form, or checkin' });
    }

    if (!db) return res.json({ success: true, id: 'mock-form' });

    try {
      // Check if form already exists for this case
      const existing = await db.query(
        'SELECT id FROM patient_forms WHERE case_id = $1 AND form_type = $2',
        [case_id, form_type]
      );

      let result;
      if (existing.rows.length > 0) {
        // Update existing form
        result = await db.query(
          `UPDATE patient_forms SET 
            form_data = $1, 
            photo = COALESCE($2, photo),
            signature = COALESCE($3, signature),
            is_complete = TRUE,
            submitted_at = NOW()
           WHERE id = $4
           RETURNING id`,
          [JSON.stringify(form_data), photo, signature, existing.rows[0].id]
        );
      } else {
        // Create new form
        result = await db.query(
          `INSERT INTO patient_forms (form_type, case_id, patient_id, form_data, photo, signature, is_complete, submitted_at)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE,NOW()) RETURNING id`,
          [form_type, case_id, patient_id, JSON.stringify(form_data), photo, signature]
        );
      }

      // Update case status based on form type
      const statusUpdates = {
        'pre_arrival': 'awaiting_travel_details',
        'checkin': 'patient_arrived'
      };
      
      if (statusUpdates[form_type]) {
        await db.query(
          'UPDATE cases SET status = $1, updated_at = NOW() WHERE id = $2',
          [statusUpdates[form_type], case_id]
        );
      }

      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // GET FORM BY CASE
  // ═══════════════════════════════════════════════════════════=

  router.get('/case/:caseId', authenticate, authorise('forms:read'), async (req, res) => {
    const { type } = req.query;
    
    if (!db) return res.json([]);

    let query = 'SELECT * FROM patient_forms WHERE case_id = $1';
    const params = [req.params.caseId];
    let idx = 2;

    if (type) {
      query += ` AND form_type = $${idx++}`;
      params.push(type);
    }

    query += ' ORDER BY submitted_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // INITIAL FORM (for patient to fill)
  // ═══════════════════════════════════════════════════════════=

  router.get('/initial/template', authenticate, async (req, res) => {
    // Return Initial Form template fields
    res.json({
      form_type: 'initial',
      title: 'Initial Enquiry Form',
      fields: [
        { name: 'name', label: 'Full Name', type: 'text', required: true },
        { name: 'address', label: 'Address', type: 'textarea', required: true },
        { name: 'country', label: 'Country', type: 'select', required: true },
        { name: 'phone', label: 'Phone Number', type: 'tel', required: true },
        { name: 'email', label: 'Email ID', type: 'email', required: true },
        { name: 'from_date', label: 'Preferred Start Date', type: 'date', required: true },
        { name: 'to_date', label: 'Preferred End Date', type: 'date', required: true },
        { name: 'referred_by', label: 'Referred By', type: 'text', required: false },
        { name: 'health_condition', label: 'Health Condition', type: 'textarea', required: false },
        { name: 'language', label: 'Preferred Language', type: 'select', required: false, 
          options: ['English', 'German', 'French', 'Japanese', 'Spanish', 'Other'] }
      ]
    });
  });

  // ═══════════════════════════════════════════════════════════=
  // PRE-ARRIVAL FORM
  // ═══════════════════════════════════════════════════════════=

  router.get('/pre_arrival/template', authenticate, async (req, res) => {
    res.json({
      form_type: 'pre_arrival',
      title: 'Pre-Arrival Form',
      fields: [
        // Auto-populated from Initial Form
        { name: 'name', label: 'Full Name', type: 'text', required: true, auto_populated: true },
        { name: 'address', label: 'Address', type: 'text', required: true, auto_populated: true },
        { name: 'country', label: 'Country', type: 'text', required: true, auto_populated: true },
        { name: 'phone', label: 'Phone', type: 'text', required: true, auto_populated: true },
        { name: 'email', label: 'Email', type: 'email', required: true, auto_populated: true },
        
        // New fields
        { name: 'any_other_name', label: 'Any Other Name (for documents)', type: 'text', required: false },
        { name: 'travel_info', label: 'Travel Information', type: 'textarea', required: true,
          placeholder: 'Flight number, arrival date/time, pickup location' },
        { name: 'advance_payment_info', label: 'Advance Payment Details', type: 'textarea', required: false,
          placeholder: 'Payment mode, transaction reference' },
        
        // Foreigner specific
        { name: 'passport_number', label: 'Passport Number', type: 'text', required: false, for: 'foreigner' },
        { name: 'passport_expiry', label: 'Passport Expiry Date', type: 'date', required: false, for: 'foreigner' },
        { name: 'visa_type', label: 'Visa Type', type: 'select', required: false, for: 'foreigner',
          options: ['Tourist', 'Business', 'Medical', 'Employment', 'Student', 'Other'] },
        { name: 'visa_expiry', label: 'Visa Expiry Date', type: 'date', required: false, for: 'foreigner' },
        
        // Indian specific
        { name: 'aadhar_number', label: 'Aadhar Number', type: 'text', required: false, for: 'indian' },
        { name: 'insurance_provider', label: 'Insurance Provider', type: 'text', required: false, for: 'indian' },
        { name: 'insurance_policy', label: 'Policy Number', type: 'text', required: false, for: 'indian' },
        
        // Emergency contact
        { name: 'emergency_contact_name', label: 'Emergency Contact Name', type: 'text', required: true },
        { name: 'emergency_contact_phone', label: 'Emergency Contact Phone', type: 'tel', required: true },
        
        { name: 'special_requests', label: 'Special Requests', type: 'textarea', required: false }
      ]
    });
  });

  // ═══════════════════════════════════════════════════════════=
  // C-FORM (for foreign patients)
  // ═══════════════════════════════════════════════════════════=

  router.get('/c_form/template', authenticate, async (req, res) => {
    res.json({
      form_type: 'c_form',
      title: 'C-Form (Foreign Tourist)',
      description: 'Required for all foreign nationals as per RBI regulations',
      fields: [
        { name: 'guest_name', label: 'Full Name (as in Passport)', type: 'text', required: true, auto_populated: true },
        { name: 'passport_number', label: 'Passport Number', type: 'text', required: true, auto_populated: true },
        { name: 'nationality', label: 'Nationality', type: 'text', required: true, auto_populated: true },
        { name: 'passport_issued_by', label: 'Passport Issued By', type: 'text', required: true },
        { name: 'visa_type', label: 'Visa Type', type: 'text', required: true, auto_populated: true },
        { name: 'visa_expiry', label: 'Visa Expiry Date', type: 'date', required: true, auto_populated: true },
        { name: 'arrival_date', label: 'Date of Arrival in India', type: 'date', required: true, auto_populated: true },
        { name: 'departure_date', label: 'Date of Departure from India', type: 'date', required: true, auto_populated: true },
        { name: 'address_in_india', label: 'Address in India', type: 'textarea', required: true },
        { name: 'purpose_of_visit', label: 'Purpose of Visit', type: 'select', required: true,
          options: ['Medical Treatment', 'Yoga/Ayurveda', 'Tourism', 'Other'] },
        { name: 'places_visited', label: 'Places to be Visited in India', type: 'textarea', required: false }
      ]
    });
  });

  // ═══════════════════════════════════════════════════════════=
  // CHECK-IN FORM
  // ═══════════════════════════════════════════════════════════=

  router.get('/checkin/template', authenticate, async (req, res) => {
    res.json({
      form_type: 'checkin',
      title: 'Check-In Form',
      description: 'Please complete this form upon arrival',
      fields: [
        { name: 'photo', label: 'Guest Photo', type: 'file', required: true, 
          description: 'Photo will be taken at reception' },
        { name: 'name', label: 'Full Name', type: 'text', required: true, auto_populated: true },
        { name: 'check_in_date', label: 'Check-In Date', type: 'date', required: true, auto_populated: true },
        { name: 'check_out_date', label: 'Check-Out Date', type: 'date', required: true, auto_populated: true },
        { name: 'room_number', label: 'Room Number', type: 'text', required: true, auto_populated: true },
        
        { name: 'id_proof', label: 'ID Proof', type: 'file', required: true,
          description: 'Passport (foreigners) / Aadhar (Indians)' },
        { name: 'contact_home_country', label: 'Contact in Home Country', type: 'text', required: true },
        { name: 'emergency_contact_name', label: 'Emergency Contact Name', type: 'text', required: true },
        { name: 'emergency_contact_phone', label: 'Emergency Contact Phone', type: 'tel', required: true },
        
        { name: 'medical_conditions', label: 'Current Medical Conditions', type: 'textarea', required: false },
        { name: 'allergies', label: 'Allergies', type: 'textarea', required: false },
        { name: 'medications', label: 'Current Medications', type: 'textarea', required: false },
        { name: 'dietary_restrictions', label: 'Dietary Restrictions', type: 'textarea', required: false },
        
        { name: 'signature', label: 'Signature', type: 'signature', required: true,
          description: 'Sign to confirm all details are accurate' }
      ]
    });
  });

  // ═══════════════════════════════════════════════════════════=
  // GET FILLED FORM
  // ═══════════════════════════════════════════════════════════=

  router.get('/:id', authenticate, authorise('forms:read'), async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query('SELECT * FROM patient_forms WHERE id = $1', [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Form not found' });
      
      const form = result.rows[0];
      // Return form data as regular object, not JSON string
      if (form.form_data && typeof form.form_data === 'string') {
        form.form_data = JSON.parse(form.form_data);
      }
      res.json(form);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // DELETE FORM
  // ═══════════════════════════════════════════════════════════=

  router.delete('/:id', authenticate, authorise('forms:write'), async (req, res) => {
    if (!db) return res.json({ success: true });
    try {
      await db.query('DELETE FROM patient_forms WHERE id = $1', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // GENERATE PDF (placeholder for future)
  // ═══════════════════════════════════════════════════════════=

  router.get('/:id/pdf', authenticate, authorise('forms:read'), async (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not connected' });
    
    // TODO: Implement PDF generation
    res.json({ 
      error: 'PDF generation not yet implemented',
      message: 'Use /api/v1/forms/:id to get form data'
    });
  });

  return router;
};