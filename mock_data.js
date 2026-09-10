/**
 * Mock data — the view onto the demo store used when PostgreSQL is absent.
 *
 * This file used to hold the fixtures themselves, as frozen literals. That
 * made demo mode read-only: `POST /drafts/:id/approve` returned success and
 * the draft stayed in the queue, because there was nothing to write to.
 *
 * The data now lives in `demo/store.js`, which is mutable. Every property
 * below is a getter reading the store's current collection, so the twenty
 * route handlers that already do `require('../mock_data').CASES` see the
 * live state — including anything changed during a demo — without any
 * change to their code, and keep working across a `store.reset()`.
 */

'use strict';

const store = require('./demo/store');

/** Defines a lazily-read, always-current view of one store collection. */
function expose(name) {
  Object.defineProperty(module.exports, name, {
    enumerable: true,
    get: () => store.collections[name],
  });
}

[
  'CASES', 'DRAFTS', 'PAYMENTS', 'TAXI', 'VAIDYAS', 'CONSULTATIONS',
  'OCCUPANCY', 'FOLLOWUPS', 'STAFF', 'NOTIFICATIONS', 'AUDIT',
  'TEMPLATES', 'AUTOMATIONS', 'INTEGRATIONS', 'SETTINGS', 'INSIGHTS',
  'KNOWLEDGE', 'ROOMS', 'BOOKINGS', 'CLUSTERS', 'LESSONS',
].forEach(expose);

// Derived rather than stored: the totals must follow the occupancy rows,
// which change when a patient checks in or out during a demo.
Object.defineProperty(module.exports, 'OCCUPANCY_REPORT', {
  enumerable: true,
  get: () => {
    const records = store.collections.OCCUPANCY;
    return {
      records,
      total_revenue: Math.round(store.revenueToDate()),
      total_patient_days: records.reduce((sum, r) => sum + (r.days || 0), 0),
      record_count: records.length,
      occupancy_rate: store.occupancyRate(),
    };
  },
});
