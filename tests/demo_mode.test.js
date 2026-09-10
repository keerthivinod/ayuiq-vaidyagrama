/**
 * Demo mode.
 *
 * Demo mode used to be read-only: every write endpoint returned
 * `{ success: true }` and changed nothing, so approving a draft left it in
 * the queue and confirming a booking freed no room. These tests hold the
 * demo to the same behaviour as the database path — the actions have to
 * have consequences, and the consequences have to be visible on the other
 * screens.
 *
 * The booking-overlap test matters most: the PostgreSQL path relies on an
 * `EXCLUDE USING gist` constraint for that guarantee, and demo mode has no
 * database to enforce it, so the check has to be right in JavaScript or
 * the demo will happily double-book a room in front of a customer.
 */

'use strict';

const store = require('../demo/store');
const demo = require('../demo/handlers');
const mock = require('../mock_data');

const iso = (offset) =>
  new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

beforeEach(() => store.reset());

describe('mock_data reflects live store state', () => {
  test('a mutation through the store is visible through mock_data', () => {
    store.update('CASES', 'C001', { status: 'qualified_inquiry' });
    expect(mock.CASES.find((c) => c.id === 'C001').status).toBe('qualified_inquiry');
  });

  test('the link survives a reset', () => {
    // mock_data exposes getters rather than the array instances, because
    // reset() rebinds the collections. Re-exporting the arrays directly
    // would leave every route reading a detached copy after a reset.
    store.update('CASES', 'C001', { status: 'discharged' });
    store.reset();
    expect(mock.CASES.find((c) => c.id === 'C001').status).toBe('new_inquiry');
  });

  test('occupancy totals are derived, not stored', () => {
    const before = mock.OCCUPANCY_REPORT.total_patient_days;
    store.insert('OCCUPANCY', {
      id: 'OC-TEST', name: 'Test Guest', room_number: 'Standard 5',
      check_in: iso(-3), check_out: null, rate_per_day: 4500,
      discount_percent: 0, days: 3, status: 'IN_HOUSE',
    });
    expect(mock.OCCUPANCY_REPORT.total_patient_days).toBe(before + 3);
  });
});

describe('approving a draft has consequences', () => {
  test('the draft leaves the queue and the case advances', () => {
    const draft = mock.DRAFTS.find((d) => d.id === 'D001');
    const before = store.find('CASES', draft.case_id);
    expect(before.status).toBe('new_inquiry');
    expect(before.first_response_at).toBeNull();

    const result = demo.approveDraft('D001', { actor: 'Priya Nair' });

    expect(result.status).toBe(200);
    expect(result.body.delivered).toBe(true);
    expect(store.find('DRAFTS', 'D001').status).toBe('SENT');

    const after = store.find('CASES', draft.case_id);
    expect(after.status).toBe('qualified_inquiry');
    expect(after.first_response_at).not.toBeNull();
    expect(after.sla_breached).toBe(false);
  });

  test('an edit is recorded so the learning loop can use it', () => {
    const result = demo.approveDraft('D002', {
      editedContent: 'A shorter reply written by a member of staff.',
      actor: 'Priya Nair',
    });
    expect(result.body.was_edited).toBe(true);
    expect(store.find('DRAFTS', 'D002').final_content).toMatch(/written by a member of staff/);
  });

  test('every approval writes an audit entry naming the actor', () => {
    const before = mock.AUDIT.length;
    demo.approveDraft('D001', { actor: 'Priya Nair' });
    expect(mock.AUDIT.length).toBe(before + 1);
    expect(mock.AUDIT[0].actor).toBe('Priya Nair');
    expect(mock.AUDIT[0].action_type).toBe('draft_approved');
  });

  test('a rejection leaves the patient visibly still waiting', () => {
    // The failure this guards against is a rejection that quietly closes
    // the loop: the draft is gone, nobody is assigned, and the patient
    // never hears back.
    const before = mock.NOTIFICATIONS.length;
    demo.rejectDraft('D003', { reason: 'Tone is wrong', actor: 'Priya Nair' });

    expect(store.find('DRAFTS', 'D003').status).toBe('REJECTED');
    expect(mock.NOTIFICATIONS.length).toBe(before + 1);
    expect(mock.NOTIFICATIONS[0].notification_type).toBe('draft_rejected');
    expect(mock.NOTIFICATIONS[0].priority).toBe('HIGH');
  });

  test('approving an unknown draft is a 404, not a silent success', () => {
    expect(demo.approveDraft('NOPE').status).toBe(404);
  });
});

describe('room availability', () => {
  test('a room under maintenance is never offered', () => {
    const offered = demo.searchAvailability({ check_in: iso(10), check_out: iso(17) }).body.rooms;
    const maintenance = store.list('ROOMS').filter((r) => r.status === 'MAINTENANCE');

    expect(maintenance.length).toBeGreaterThan(0);
    for (const room of maintenance) {
      expect(offered.some((r) => r.room_number === room.room_number)).toBe(false);
    }
  });

  test('a room occupied by an in-house patient is not offered', () => {
    const inHouse = store.list('OCCUPANCY').find((o) => o.status === 'IN_HOUSE');
    const offered = demo.searchAvailability({ check_in: iso(1), check_out: iso(5) }).body.rooms;
    expect(offered.some((r) => r.room_number === inHouse.room_number)).toBe(false);
  });

  test('party size is respected', () => {
    const offered = demo.searchAvailability({
      check_in: iso(40), check_out: iso(50), adults: 3,
    }).body.rooms;
    expect(offered.length).toBeGreaterThan(0);
    for (const room of offered) expect(room.max_occupancy).toBeGreaterThanOrEqual(3);
  });
});

describe('booking a room', () => {
  const guest = {
    guest_name: 'Elena Fischer',
    guest_email: 'elena@example.de',
    guest_country: 'Germany',
    adults: 1,
  };

  function book(roomId, checkIn, checkOut, reference = 'VG-TEST-1') {
    return demo.createBooking(
      { ...guest, room_id: roomId, check_in_date: checkIn, check_out_date: checkOut },
      reference
    );
  }

  test('a website booking lands as provisional, never confirmed', () => {
    // A Panchakarma stay is a clinical admission. An anonymous web form
    // must not commit inventory before a physician has screened the
    // patient for suitability.
    const room = demo.searchAvailability({ check_in: iso(30), check_out: iso(44) }).body.rooms[0];
    const result = book(room.id, iso(30), iso(44));

    expect(result.status).toBe(200);
    expect(result.body.status).toBe('provisional');
    expect(store.list('BOOKINGS')[0].status).toBe('provisional');
  });

  test('the request also enters the admissions queue as a case', () => {
    // Filing it only in the booking table is how web requests go
    // unanswered: nobody working the admissions queue would ever see it.
    const room = demo.searchAvailability({ check_in: iso(30), check_out: iso(44) }).body.rooms[0];
    book(room.id, iso(30), iso(44));

    const kase = mock.CASES.find((c) => c.name === 'Elena Fischer');
    expect(kase).toBeDefined();
    expect(kase.status).toBe('new_inquiry');
    expect(kase.channel).toBe('WEBSITE_FORM');
  });

  test('an overlapping booking for the same room is refused', () => {
    const room = demo.searchAvailability({ check_in: iso(30), check_out: iso(44) }).body.rooms[0];
    expect(book(room.id, iso(30), iso(44), 'VG-A').status).toBe(200);

    // Overlaps the middle of the existing stay.
    expect(book(room.id, iso(35), iso(40), 'VG-B').status).toBe(409);
    // Overlaps the front edge.
    expect(book(room.id, iso(25), iso(32), 'VG-C').status).toBe(409);
    // Overlaps the back edge.
    expect(book(room.id, iso(42), iso(50), 'VG-D').status).toBe(409);
  });

  test('a booking starting the day another ends is allowed', () => {
    // Half-open intervals: a guest leaving on the 14th frees the room for
    // a guest arriving on the 14th. Treating the range as closed would
    // block a legitimate same-day turnover on every room.
    const room = demo.searchAvailability({ check_in: iso(30), check_out: iso(44) }).body.rooms[0];
    expect(book(room.id, iso(30), iso(44), 'VG-A').status).toBe(200);
    expect(book(room.id, iso(44), iso(50), 'VG-E').status).toBe(200);
  });

  test('a cancelled booking releases the dates', () => {
    const room = demo.searchAvailability({ check_in: iso(30), check_out: iso(44) }).body.rooms[0];
    book(room.id, iso(30), iso(44), 'VG-A');
    demo.cancelBooking('VG-A', { reason: 'Patient postponed' });
    expect(book(room.id, iso(30), iso(44), 'VG-F').status).toBe(200);
  });
});

describe('the reception lifecycle', () => {
  function bookedRoom() {
    const room = demo.searchAvailability({ check_in: iso(2), check_out: iso(9) }).body.rooms[0];
    demo.createBooking({
      room_id: room.id, check_in_date: iso(2), check_out_date: iso(9),
      guest_name: 'Elena Fischer', guest_email: 'elena@example.de', adults: 1,
    }, 'VG-LIFE');
    return room;
  }

  test('check-in requires a confirmed booking', () => {
    bookedRoom();
    expect(demo.checkinBooking('VG-LIFE').status).toBe(409);

    demo.confirmBooking('VG-LIFE', { actor: 'Sita K.' });
    expect(demo.checkinBooking('VG-LIFE', { actor: 'Sita K.' }).status).toBe(200);
  });

  test('check-in puts the guest in the occupancy register and takes the room', () => {
    const room = bookedRoom();
    demo.confirmBooking('VG-LIFE');
    demo.checkinBooking('VG-LIFE');

    expect(mock.OCCUPANCY.some((o) => o.name === 'Elena Fischer' && o.status === 'IN_HOUSE')).toBe(true);
    expect(store.findRoom(room.room_number).status).toBe('OCCUPIED');
  });

  test('checkout leaves billing pending rather than closing the stay', () => {
    // Marking a stay complete before the bill is reconciled loses revenue
    // quietly, so checkout stops at checkout_pending.
    const room = bookedRoom();
    demo.confirmBooking('VG-LIFE');
    demo.checkinBooking('VG-LIFE');
    const result = demo.checkoutBooking('VG-LIFE');

    expect(result.body.status).toBe('checkout_pending');
    expect(store.findRoom(room.room_number).status).toBe('AVAILABLE');
    expect(store.findRoom(room.room_number).housekeeping).toBe('DIRTY');
  });

  test('a cancelled booking cannot be confirmed', () => {
    bookedRoom();
    demo.cancelBooking('VG-LIFE', { reason: 'Changed plans' });
    expect(demo.confirmBooking('VG-LIFE').status).toBe(409);
  });
});

describe('payments', () => {
  test('verifying a payment advances the case and alerts admissions', () => {
    const payment = mock.PAYMENTS.find((p) => p.status === 'DETECTED');
    const notifications = mock.NOTIFICATIONS.length;

    const result = demo.verifyPayment(payment.id, { actor: 'Rajan P.' });

    expect(result.status).toBe(200);
    expect(store.find('PAYMENTS', payment.id).status).toBe('VERIFIED');
    expect(store.find('PAYMENTS', payment.id).verified_by).toBe('Rajan P.');
    expect(store.find('CASES', payment.case_id).status).toBe('payment_received');
    expect(mock.NOTIFICATIONS.length).toBe(notifications + 1);
  });
});

describe('airport transfers', () => {
  test('assigning a driver moves the transfer from requested to booked', () => {
    // Reception's complaint about the old system: a named driver against a
    // booking still showing "requested", so nobody knew if it was arranged.
    const requested = mock.TAXI.find((t) => t.status === 'requested');
    const result = demo.updateTaxi(requested.id, {
      driver_name: 'Suresh Babu', driver_phone: '+91 98765 11111',
    }, { actor: 'Sita K.' });

    expect(result.status).toBe(200);
    expect(store.find('TAXI', requested.id).status).toBe('booked');
    expect(store.find('TAXI', requested.id).driver).toBe('Suresh Babu');
  });
});

describe('demo dates are the dates a person in the hospital would name', () => {
  const dataset = require('../demo/dataset');

  // `toISOString().slice(0, 10)` on a local midnight returns the previous
  // day in every timezone ahead of UTC — including India, where this
  // hospital is. Every date in the seed came out one day early: the guest
  // "arriving tomorrow" showed today's date, and stays were a night short.
  test('date(0) is today in local time', () => {
    expect(dataset.date(0)).toBe(new Date().toLocaleDateString('en-CA'));
  });

  test('offsets move by whole days in both directions', () => {
    const day = 86400000;
    const asDate = (iso) => new Date(`${iso}T00:00:00Z`).getTime();

    expect(asDate(dataset.date(1)) - asDate(dataset.date(0))).toBe(day);
    expect(asDate(dataset.date(0)) - asDate(dataset.date(-1))).toBe(day);
    expect(asDate(dataset.date(30)) - asDate(dataset.date(0))).toBe(30 * day);
  });

  test('a scheduled time keeps its local wall-clock hour', () => {
    // 14:30 has to mean 14:30 where the hospital is, not 09:00 UTC shown
    // to Indian staff.
    const iso = dataset.at(1, 14, 30);
    const local = new Date(iso);
    expect(local.getHours()).toBe(14);
    expect(local.getMinutes()).toBe(30);
  });

  test('the arriving guest, their room and their transfer agree on the date', () => {
    // The mismatch this guards against was found by the agent reading its
    // own demo data and reporting a one-day discrepancy between the
    // occupancy register and the airport transfer.
    const arriving = mock.OCCUPANCY.find((o) => o.status === 'ARRIVING');
    expect(arriving).toBeDefined();

    const kase = mock.CASES.find((c) => c.name === arriving.name);
    expect(kase.arrival_request_date).toBe(arriving.check_in);

    const transfer = mock.TAXI.find((t) => t.patient === arriving.name);
    expect(transfer.arrival_at.slice(0, 10)).toBe(
      new Date(`${arriving.check_in}T12:00:00`).toLocaleDateString('en-CA')
    );
  });
});

describe('opening a case by hand', () => {
  test('the case reaches the queue rather than returning a fabricated id', () => {
    // The demo branch of POST /cases returned { success: true,
    // id: 'mock-id' } and stored nothing. The console reported success
    // and the patient was nowhere.
    const before = store.list('CASES').length;

    const result = demo.createCase({
      name: 'Anneke de Vries',
      country: 'Netherlands',
      email: 'anneke@example.nl',
      health_condition: 'Rheumatoid arthritis, 4 years',
      channel: 'VOICE_CALL',
      priority: 'HIGH',
    });

    expect(result.status).toBe(200);
    expect(store.list('CASES')).toHaveLength(before + 1);

    const filed = store.find('CASES', result.body.id);
    expect(filed.name).toBe('Anneke de Vries');
    expect(filed.channel).toBe('VOICE_CALL');
    expect(filed.priority).toBe('HIGH');
    expect(filed.initials).toBe('AD');
    // A hand-filed case is an enquiry, not an admission.
    expect(filed.status).toBe('new_inquiry');
    expect(filed.room_number).toBeNull();
  });

  test('it is visible through mock_data, so the cases route returns it', () => {
    const { body } = demo.createCase({ name: 'Tomas Lindqvist' });
    expect(mock.CASES.some((c) => c.id === body.id)).toBe(true);
  });

  test('it writes an audit line naming who opened it', () => {
    demo.createCase({ name: 'Priya Nair' }, { actor: 'reception@vaidyagrama.com' });

    const entry = store.list('AUDIT').find((a) => a.action_type === 'case_created');
    expect(entry).toBeDefined();
    expect(entry.actor).toBe('reception@vaidyagrama.com');
    expect(entry.patient).toBe('Priya Nair');
  });

  test('a case with no name is refused rather than filed as blank', () => {
    const before = store.list('CASES').length;
    const result = demo.createCase({ country: 'Spain' });

    expect(result.status).toBe(400);
    expect(store.list('CASES')).toHaveLength(before);
  });
});

describe('the demo dataset honours the database contract', () => {
  // The console reads what the SQL path returns. Where the fixture used
  // different names or different casing, the field silently arrived as
  // undefined and the screen filled with placeholder text: every patient
  // in the live feed read "No condition recorded".

  test('cases carry health_condition, the column name the schema uses', () => {
    for (const kase of store.list('CASES')) {
      expect(typeof kase.health_condition).toBe('string');
      expect(kase.health_condition.length).toBeGreaterThan(0);
      expect(kase).not.toHaveProperty('condition');
    }
  });

  test('drafts carry it too, so the approvals queue can show it', () => {
    for (const draft of store.list('DRAFTS')) {
      expect(typeof draft.health_condition).toBe('string');
    }
  });

  test('channels use the channel_type enum values, not display casing', () => {
    // 'WhatsApp' never matches the WHATSAPP the filter dropdown sends,
    // so the channel filter silently returned nothing.
    const allowed = new Set([
      'EMAIL', 'WHATSAPP', 'VOICE_CALL', 'WEBSITE_FORM',
      'WALK_IN', 'SOCIAL_MEDIA', 'REFERRAL', 'INSTAGRAM', 'SMS',
    ]);
    for (const kase of store.list('CASES')) {
      expect(allowed.has(kase.channel)).toBe(true);
    }
  });

  test('every conversion stage names a status some case can actually hold', () => {
    // The pipeline widget matches these against live case statuses. A
    // stage whose status matches nothing silently reads zero forever.
    const statuses = new Set(store.list('CASES').map((c) => c.status));
    const stages = store.collections.INSIGHTS.conversion_stages;

    expect(stages.length).toBeGreaterThan(0);
    for (const stage of stages) {
      expect(typeof stage.status).toBe('string');
      expect(stage.status).not.toBe('');
    }
    // At least half the funnel must correspond to cases on hand, or the
    // dashboard shows a column of zeros next to a queue full of patients.
    const matched = stages.filter((s) => statuses.has(s.status));
    expect(matched.length).toBeGreaterThanOrEqual(Math.ceil(stages.length / 2));
  });
});

describe('the journey view has something to search on', () => {
  // The journey list matches on name, email, phone and a date range. The
  // console can only offer that if the case records actually carry those
  // fields; the adapter that feeds the view previously dropped the raw
  // dates, so every stage on screen read "—".

  test('every case carries the fields the journey search matches', () => {
    for (const kase of store.list('CASES')) {
      expect(kase.name).toBeTruthy();
      expect(kase.email).toBeTruthy();
      expect(kase.phone).toBeTruthy();
      expect(kase.created_at).toBeTruthy();
      expect(Number.isNaN(new Date(kase.created_at).getTime())).toBe(false);
    }
  });

  test('arrival dates are calendar days, comparable as plain strings', () => {
    // The date filter compares YYYY-MM-DD lexically. A timestamp or a
    // localised date here would make every range comparison wrong.
    const withArrival = store.list('CASES').filter((c) => c.arrival_request_date);
    expect(withArrival.length).toBeGreaterThan(0);
    for (const kase of withArrival) {
      expect(kase.arrival_request_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  test('phone numbers keep their punctuation, so the search must strip it', () => {
    // Held as "+44 7700 900123"; nobody types the spaces back the same
    // way, which is why the search compares digits only.
    const spaced = store.list('CASES').filter((c) => /[\s+()-]/.test(c.phone));
    expect(spaced.length).toBeGreaterThan(0);
  });
});

describe('requests made on the public website reach the staff', () => {
  // Both of these returned `{ success: true }` and a reference number
  // from demo mode while storing nothing. The patient saw a confirmation;
  // no queue, case, audit line or notification ever knew about it.

  test('a consultation request files a case and a scheduled consultation', () => {
    const cases = store.list('CASES').length;
    const consultations = store.list('CONSULTATIONS').length;

    const { status, body } = demo.requestConsultation({
      guest_name: 'Lars Andersen',
      guest_email: 'lars@example.dk',
      guest_phone: '+45 20 11 22 33',
      guest_country: 'Denmark',
      doctor_id: 'V001',
      consultation_type_id: 'INITIAL',
      consultation_date: iso(12),
      start_time: '09:30',
    }, 'VG-TEST-1');

    expect(status).toBe(200);
    expect(store.list('CASES')).toHaveLength(cases + 1);
    expect(store.list('CONSULTATIONS')).toHaveLength(consultations + 1);

    const filed = store.find('CASES', body.case_id);
    expect(filed.status).toBe('consultation_scheduled');
    expect(filed.channel).toBe('WEBSITE_FORM');

    const booked = store.list('CONSULTATIONS').find((c) => c.case_id === filed.id);
    expect(booked.vaidya_name).toBe('Vaidya Devan Nair');
    expect(booked.status).toBe('SCHEDULED');
  });

  test('the fee comes from the catalogue, never from the request', () => {
    // A client-supplied fee would let a caller book at any price.
    const { body } = demo.requestConsultation({
      guest_name: 'Fee Tamperer',
      guest_email: 'tamper@example.com',
      doctor_id: 'V001',
      consultation_type_id: 'INITIAL',
      consultation_date: iso(5),
      start_time: '10:00',
      fee: 1,
    }, 'VG-TEST-2');

    const booked = store.list('CONSULTATIONS').find((c) => c.case_id === body.case_id);
    expect(booked.fee).toBe(1000);
  });

  test('a free chat is filed as an enquiry with a follow-up, not as a consultation', () => {
    // It is deliberately not a consultation: no diagnosis, no fee. But it
    // must still land somewhere a person will look.
    const consultations = store.list('CONSULTATIONS').length;
    const { body } = demo.requestFreeSession({
      guest_name: 'Meera Krishnan',
      guest_email: 'meera@example.in',
      health_issue_summary: 'Recurring digestive trouble',
    });

    expect(store.list('CONSULTATIONS')).toHaveLength(consultations);

    const task = store.list('FOLLOWUPS').find((f) => f.case_id === body.case_id);
    expect(task).toBeDefined();
    expect(task.status).toBe('PENDING');
    expect(task.content).toContain('Recurring digestive trouble');
  });

  test('the same person enquiring twice is one patient, not two', () => {
    demo.requestFreeSession({
      guest_name: 'Sofia Rossi',
      guest_email: 'sofia@example.it',
      health_issue_summary: 'Back pain',
    });
    const after = store.list('CASES').length;

    const { body } = demo.requestConsultation({
      guest_name: 'Sofia Rossi',
      guest_email: 'SOFIA@example.it',   // same person, different casing
      doctor_id: 'V002',
      consultation_type_id: 'INITIAL',
      consultation_date: iso(9),
      start_time: '11:00',
    }, 'VG-TEST-3');

    expect(store.list('CASES')).toHaveLength(after);
    expect(store.find('CASES', body.case_id).name).toBe('Sofia Rossi');
  });

  test('both raise a notification, so nothing waits unseen', () => {
    const before = store.list('NOTIFICATIONS').length;
    demo.requestFreeSession({
      guest_name: 'Ana Silva',
      guest_email: 'ana@example.br',
      health_issue_summary: 'Insomnia',
    });
    expect(store.list('NOTIFICATIONS').length).toBeGreaterThan(before);
  });
});

describe('learning from what staff change', () => {
  const marketDraft = () => store.list('DRAFTS').find((d) => d.name === 'Margaret Sullivan');

  test('an edit proposes a lesson; an unchanged approval proposes none', () => {
    const draft = marketDraft();
    const clean = demo.approveDraft(draft.id, { actor: 'reception@vaidyagrama.com' });
    expect(clean.body.lessons_proposed).toHaveLength(0);

    store.reset();
    const edited = marketDraft();
    const result = demo.approveDraft(edited.id, {
      editedContent: edited.ai_generated_content.replace('Dear Margaret,', 'Dear Margaret ji,'),
      actor: 'reception@vaidyagrama.com',
    });
    expect(result.body.lessons_proposed).toHaveLength(1);
    expect(result.body.lessons_proposed[0].scope).toBe('patient');
  });

  test('a proposed lesson changes nothing until a person approves it', () => {
    // The whole point of the review step: one coordinator's edit does not
    // silently rewrite what every future patient reads.
    const draft = marketDraft();
    demo.approveDraft(draft.id, {
      editedContent: draft.ai_generated_content.replace('Dear Margaret,', 'Dear Margaret ji,'),
      actor: 'reception@vaidyagrama.com',
    });
    expect(demo.lessonsPromptBlock('P001')).not.toMatch(/Margaret ji/);

    const pending = store.list('LESSONS').find((l) => /Margaret ji/.test(l.instruction || ''));
    demo.reviewLesson(pending.id, { approve: true, actor: 'admin@vaidyagrama.com' });
    expect(demo.lessonsPromptBlock('P001')).toMatch(/Margaret ji/);
  });

  test('a per-patient lesson reaches that patient and nobody else', () => {
    const draft = marketDraft();
    demo.approveDraft(draft.id, {
      editedContent: draft.ai_generated_content.replace('Dear Margaret,', 'Dear Margaret ji,'),
      actor: 'reception@vaidyagrama.com',
    });
    const pending = store.list('LESSONS').find((l) => /Margaret ji/.test(l.instruction || ''));
    demo.reviewLesson(pending.id, { approve: true });

    expect(demo.lessonsPromptBlock('P001')).toMatch(/Margaret ji/);
    // Rolf Bauer in Germany must not be greeted "Rolf ji".
    expect(demo.lessonsPromptBlock('P002')).not.toMatch(/ji/);
  });

  test('a rejected lesson is never applied', () => {
    const draft = marketDraft();
    demo.approveDraft(draft.id, {
      editedContent: draft.ai_generated_content.replace('Dear Margaret,', 'Dear Maggie,'),
      actor: 'reception@vaidyagrama.com',
    });
    const pending = store.list('LESSONS').find((l) => /Maggie/.test(l.instruction || ''));
    demo.reviewLesson(pending.id, { approve: false, actor: 'admin@vaidyagrama.com' });

    expect(store.find('LESSONS', pending.id).status).toBe('rejected');
    expect(demo.lessonsPromptBlock('P001')).not.toMatch(/Maggie/);
  });

  test('a newer lesson supersedes the one it contradicts', () => {
    // Margaret starts out addressed as "Mrs Sullivan". Both cannot be true,
    // and a prompt holding both would leave the model to pick one.
    expect(demo.lessonsPromptBlock('P001')).toMatch(/Mrs Sullivan/);

    const draft = marketDraft();
    demo.approveDraft(draft.id, {
      editedContent: draft.ai_generated_content.replace('Dear Margaret,', 'Dear Margaret ji,'),
      actor: 'reception@vaidyagrama.com',
    });
    const pending = store.list('LESSONS').find((l) => /Margaret ji/.test(l.instruction || ''));
    const result = demo.reviewLesson(pending.id, { approve: true });

    expect(result.body.superseded).toHaveLength(1);
    expect(store.find('LESSONS', 'LS001').status).toBe('superseded');
    const block = demo.lessonsPromptBlock('P001');
    expect(block).toMatch(/Margaret ji/);
    expect(block).not.toMatch(/Mrs Sullivan/);
  });

  test('a lesson cannot be reviewed twice', () => {
    const pending = store.list('LESSONS').find((l) => l.status === 'proposed');
    expect(demo.reviewLesson(pending.id, { approve: true }).status).toBe(200);
    expect(demo.reviewLesson(pending.id, { approve: true }).status).toBe(409);
  });

  test('an edit that would teach a forbidden claim is refused and audited', () => {
    // The coordinator gets their edit sent — we do not block the reply.
    // What is blocked is the system learning from it.
    const draft = marketDraft();
    // Appended so it lands in the closing block, which is a region the
    // system does learn from. A stray claim in the body is not extracted
    // at all today; the sign-off is, which makes this the dangerous case.
    const dangerous = draft.ai_generated_content + '\nYour room is confirmed and reserved.';

    demo.approveDraft(draft.id, { editedContent: dangerous, actor: 'reception@vaidyagrama.com' });

    const learned = store.list('LESSONS').filter((l) => /confirmed/i.test(l.after || ''));
    expect(learned).toHaveLength(0);

    const refusal = store.list('AUDIT').find((a) => a.action_type === 'lesson_refused');
    expect(refusal).toBeDefined();
    expect(refusal.details).toMatch(/confirmation/i);
  });

  test('house style reaches every patient', () => {
    // The seeded sign-off lesson is global and already active.
    expect(demo.lessonsPromptBlock('P001')).toMatch(/422 2364200/);
    expect(demo.lessonsPromptBlock('P007')).toMatch(/422 2364200/);
  });
});
