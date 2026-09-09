/**
 * AyuIQ — Intake Form + Medical File Upload Routes
 */

const express  = require('express');
const router   = express.Router();
const { authenticate, authorise } = require('../middleware/auth');
const { auditPatientAccess } = require('../middleware/phi_audit');

module.exports = function (db) {

  // GET pre-filled intake form for a case
  router.get('/cases/:caseId/intake', authenticate, authorise('cases:read'), auditPatientAccess('intake_form', { idParam: 'caseId' }), async (req, res) => {
    const { generateIntakeForm, buildPrefilledURL } = require('../ai/intake');
    const { config } = require('../config');
    const tenantId = req.user?.tenant_id || 'default';

    const form    = await generateIntakeForm(db, req.params.caseId, tenantId);
    const url     = buildPrefilledURL(config.hospital.website + '/intake', form);
    res.json({ form, prefilled_url: url });
  });

  // POST medical file (PDF / image) — parse and store findings
  router.post('/cases/:caseId/medical-file', authenticate, authorise('cases:write'), auditPatientAccess('medical_report', { idParam: 'caseId' }), async (req, res) => {
    // Expect multipart/form-data with file field
    // For simplicity: accept base64 encoded file in body
    const { file_base64, mime_type } = req.body;
    if (!file_base64 || !mime_type) {
      return res.status(400).json({ error: 'file_base64 and mime_type required' });
    }

    const { parseMedicalFile } = require('../ai/pdf_parser');
    const tenantId = req.user?.tenant_id || 'default';

    try {
      const buffer = Buffer.from(file_base64, 'base64');
      const result = await parseMedicalFile(buffer, mime_type, req.params.caseId, db, tenantId);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
