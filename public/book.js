/**
 * Vaidyagrama — admissions page behaviour.
 *
 * Deliberately an external file rather than an inline <script>. The page
 * used to need a route-scoped CSP exception (script-src 'unsafe-inline')
 * purely so its own script would run; with the code here the booking page
 * runs under the same strict policy as everything else.
 *
 * Every listener is attached with addEventListener. There are no inline
 * on* attributes anywhere in book.html, and none should be added.
 */
(function () {
  'use strict';

  var API_BASE = window.location.origin + '/api/v1/roomsys';

  /** Shortest therapeutic stay, from the knowledge base the agent quotes. */
  var MIN_NIGHTS = 14;
  var PANCHAKARMA_NIGHTS = 21;

  // ── Small helpers ─────────────────────────────────────────

  function $(id) { return document.getElementById(id); }

  /**
   * Builds an element with text content.
   *
   * Text is set through textContent, never innerHTML, so a patient's own
   * words — or anything an API returns — cannot become markup.
   */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function money(value) {
    return '₹' + Number(value || 0).toLocaleString('en-IN');
  }

  function isoToday() {
    var d = new Date();
    return [d.getFullYear(),
            String(d.getMonth() + 1).padStart(2, '0'),
            String(d.getDate()).padStart(2, '0')].join('-');
  }

  function nightsBetween(from, to) {
    if (!from || !to) return 0;
    var ms = new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00');
    return ms > 0 ? Math.round(ms / 86400000) : 0;
  }

  function longDate(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function errorBox(message) {
    var box = el('div', 'form-error');
    box.setAttribute('role', 'alert');
    box.textContent = message;
    return box;
  }

  function showError(containerId, message) {
    var host = $(containerId);
    if (!host) return;
    clear(host);
    if (message) host.appendChild(errorBox(message));
  }

  // ── Selects that were arbitrarily short ───────────────────
  //
  // Adults stopped at four and children at two, for no reason anyone
  // could have defended to a family of five. Patients also had to pick
  // "Other" unless they came from one of thirteen listed countries —
  // including patients from the UAE and Mexico, who are in our own
  // records. Both lists are now as long as reality requires.

  var COUNTRIES = [
    'Afghanistan','Albania','Algeria','Andorra','Angola','Argentina','Armenia','Australia',
    'Austria','Azerbaijan','Bahamas','Bahrain','Bangladesh','Barbados','Belarus','Belgium',
    'Belize','Benin','Bhutan','Bolivia','Bosnia and Herzegovina','Botswana','Brazil','Brunei',
    'Bulgaria','Burkina Faso','Burundi','Cambodia','Cameroon','Canada','Cape Verde',
    'Central African Republic','Chad','Chile','China','Colombia','Comoros','Congo','Costa Rica',
    "Côte d'Ivoire",'Croatia','Cuba','Cyprus','Czechia','Denmark','Djibouti','Dominica',
    'Dominican Republic','Ecuador','Egypt','El Salvador','Equatorial Guinea','Eritrea','Estonia',
    'Eswatini','Ethiopia','Fiji','Finland','France','Gabon','Gambia','Georgia','Germany','Ghana',
    'Greece','Grenada','Guatemala','Guinea','Guinea-Bissau','Guyana','Haiti','Honduras','Hungary',
    'Iceland','India','Indonesia','Iran','Iraq','Ireland','Israel','Italy','Jamaica','Japan',
    'Jordan','Kazakhstan','Kenya','Kiribati','Kuwait','Kyrgyzstan','Laos','Latvia','Lebanon',
    'Lesotho','Liberia','Libya','Liechtenstein','Lithuania','Luxembourg','Madagascar','Malawi',
    'Malaysia','Maldives','Mali','Malta','Marshall Islands','Mauritania','Mauritius','Mexico',
    'Micronesia','Moldova','Monaco','Mongolia','Montenegro','Morocco','Mozambique','Myanmar',
    'Namibia','Nauru','Nepal','Netherlands','New Zealand','Nicaragua','Niger','Nigeria',
    'North Korea','North Macedonia','Norway','Oman','Pakistan','Palau','Palestine','Panama',
    'Papua New Guinea','Paraguay','Peru','Philippines','Poland','Portugal','Qatar','Romania',
    'Russia','Rwanda','Saint Kitts and Nevis','Saint Lucia','Saint Vincent and the Grenadines',
    'Samoa','San Marino','São Tomé and Príncipe','Saudi Arabia','Senegal','Serbia',
    'Seychelles','Sierra Leone','Singapore','Slovakia','Slovenia','Solomon Islands','Somalia',
    'South Africa','South Korea','South Sudan','Spain','Sri Lanka','Sudan','Suriname','Sweden',
    'Switzerland','Syria','Taiwan','Tajikistan','Tanzania','Thailand','Timor-Leste','Togo',
    'Tonga','Trinidad and Tobago','Tunisia','Turkey','Turkmenistan','Tuvalu','Uganda','Ukraine',
    'United Arab Emirates','United Kingdom','United States','Uruguay','Uzbekistan','Vanuatu',
    'Vatican City','Venezuela','Vietnam','Yemen','Zambia','Zimbabwe'
  ];

  function fillCountries(select) {
    if (!select) return;
    select.appendChild(new Option('Select your country', ''));
    COUNTRIES.forEach(function (name) { select.appendChild(new Option(name, name)); });
  }

  function fillCount(select, min, max, singular, plural, zeroLabel, preselect) {
    if (!select) return;
    for (var i = min; i <= max; i++) {
      var label = i === 0 ? zeroLabel : i + ' ' + (i === 1 ? singular : plural);
      var option = new Option(label, String(i));
      if (i === preselect) option.selected = true;
      select.appendChild(option);
    }
  }

  // ── Tabs ──────────────────────────────────────────────────
  //
  // Real tabs: arrow keys move between them, aria-selected says which is
  // active, and the inactive panels are `hidden` rather than merely
  // invisible so a screen reader does not read three forms at once.

  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));

  function selectTab(name, focus) {
    tabs.forEach(function (tab) {
      var active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      var panel = $(tab.getAttribute('aria-controls'));
      if (panel) panel.hidden = !active;
      if (active && focus) tab.focus();
    });
    clear($('results'));
    if (name === 'consultation') loadPhysicians();
  }

  tabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () { selectTab(tab.dataset.tab, false); });
    tab.addEventListener('keydown', function (event) {
      var step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      var next = tabs[(index + step + tabs.length) % tabs.length];
      selectTab(next.dataset.tab, true);
    });
  });

  // ── Stay: dates and length ────────────────────────────────

  var checkIn = $('checkIn');
  var checkOut = $('checkOut');

  function describeStay() {
    var nights = nightsBetween(checkIn.value, checkOut.value);
    var label = $('stayLength');
    var warn = $('stayWarning');

    clear(label);
    clear(warn);
    if (!nights) return;

    label.appendChild(el('b', null, nights));
    label.appendChild(el('span', null, nights === 1 ? ' night' : ' nights'));

    // Said before they search, not after they have chosen a cottage. A
    // stay shorter than the programme needs is the single most common
    // reason a request cannot be accepted as made.
    if (nights < MIN_NIGHTS) {
      var notice = el('div', 'notice');
      notice.appendChild(el('span', null, '▲'));
      var text = el('span');
      text.appendChild(el('strong', null, 'That is shorter than a course of treatment.'));
      text.appendChild(document.createTextNode(
        ' The shortest therapeutic stay is ' + MIN_NIGHTS + ' nights, and Panchakarma is usually ' +
        PANCHAKARMA_NIGHTS + ' to 28. You are welcome to send the request as it stands — a physician ' +
        'will tell you what your condition actually needs.'));
      notice.appendChild(text);
      warn.appendChild(notice);
    }
  }

  function syncDateBounds() {
    var today = isoToday();
    checkIn.min = today;
    checkOut.min = checkIn.value && checkIn.value > today ? checkIn.value : today;
    // Leaving before arriving is not a date range anyone meant to enter.
    if (checkIn.value && checkOut.value && checkOut.value <= checkIn.value) checkOut.value = '';
    describeStay();
  }

  checkIn.addEventListener('change', syncDateBounds);
  checkOut.addEventListener('change', describeStay);

  // ── Stay: search ──────────────────────────────────────────

  var lastSearch = null;

  $('searchForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    var results = $('results');

    if (!checkIn.value || !checkOut.value) {
      clear(results);
      results.appendChild(errorBox('Please choose the day you arrive and the day you leave.'));
      return;
    }
    var nights = nightsBetween(checkIn.value, checkOut.value);
    if (nights < 1) {
      clear(results);
      results.appendChild(errorBox('The day you leave must be after the day you arrive.'));
      return;
    }

    clear(results);
    results.appendChild(el('div', 'spinner'));

    try {
      var response = await fetch(API_BASE + '/availability?check_in=' + encodeURIComponent(checkIn.value) +
        '&check_out=' + encodeURIComponent(checkOut.value) +
        '&adults=' + encodeURIComponent($('adults').value));
      var data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not check availability.');

      lastSearch = { checkIn: checkIn.value, checkOut: checkOut.value, nights: nights };
      renderRooms(data.rooms || [], nights);
    } catch (err) {
      clear(results);
      var box = el('div', 'empty');
      box.appendChild(el('h3', null, 'We could not check availability'));
      box.appendChild(el('p', null,
        'Something went wrong at our end. Please try again, or call admissions on +91 422 2364200.'));
      results.appendChild(box);
    }
  });

  /**
   * Rooms grouped by kind.
   *
   * The list used to render one card per room: six cottages identical in
   * every respect but their number, which is a wall to scroll past rather
   * than a choice to make. Nobody picks between Cottage 1 and Cottage 3 —
   * they pick a cottage, and the village decides which one.
   */
  function renderRooms(rooms, nights) {
    var results = $('results');
    clear(results);

    if (!rooms.length) {
      var empty = el('div', 'empty');
      empty.appendChild(el('h3', null, 'Nothing free for those dates'));
      empty.appendChild(el('p', null,
        'The village is small and fills early. Try a different fortnight, or call admissions ' +
        'on +91 422 2364200 — they often know of a change before it reaches this page.'));
      results.appendChild(empty);
      return;
    }

    var groups = new Map();
    rooms.forEach(function (room) {
      var key = room.room_type || room.category_name || 'room';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(room);
    });

    var head = el('div', 'results-head');
    head.appendChild(el('h2', null, 'What is free for those dates'));
    head.appendChild(el('span', 'meta',
      nights + (nights === 1 ? ' night' : ' nights') + ' · ' +
      longDate(lastSearch.checkIn) + ' to ' + longDate(lastSearch.checkOut)));
    results.appendChild(head);

    // Least expensive first: the choice is about the room, not the price,
    // and starting at the top of the range reads as a nudge.
    var kinds = Array.from(groups.values()).sort(function (a, b) {
      return (a[0].rate_inr || 0) - (b[0].rate_inr || 0);
    });

    kinds.forEach(function (kind) {
      results.appendChild(roomCard(kind, nights));
    });

    var note = el('p', 'field-hint');
    note.style.marginTop = '0.9rem';
    note.textContent = 'Tariffs are per night, in Indian rupees, for the cottage. ' +
      'Treatment, consultations and food are quoted separately once a physician has set your programme.';
    results.appendChild(note);
  }

  function roomCard(kind, nights) {
    var room = kind[0];
    var rate = room.rate_inr || 0;
    var type = String(room.room_type || '').toLowerCase();

    var card = el('div', 'room');

    var swatch = el('div', 'room-swatch ' + (type === 'suite' ? 'suite' : type === 'standard' ? 'standard' : ''));
    swatch.appendChild(el('span', 'room-swatch-label', room.category_name || room.room_type || 'Room'));
    card.appendChild(swatch);

    var body = el('div');

    var head = el('div', 'room-head');
    head.appendChild(el('h3', 'room-name', room.category_name || room.room_type));
    var left = el('span', 'room-left' + (kind.length <= 2 ? ' few' : ''),
      kind.length === 1 ? 'Last one free' : kind.length + ' free');
    head.appendChild(left);
    body.appendChild(head);

    var meta = el('div', 'room-meta');
    meta.appendChild(el('span', null, 'Sleeps ' + room.max_occupancy));
    if (room.view_description) meta.appendChild(el('span', null, room.view_description));
    // Named because a patient asks for "a cottage in Tulasi", not room 7.
    var clusters = Array.from(new Set(kind.map(function (r) { return r.cluster_name; }).filter(Boolean)));
    if (clusters.length) meta.appendChild(el('span', null, clusters.join(' · ')));
    body.appendChild(meta);

    if (room.description) body.appendChild(el('p', 'room-desc', room.description));

    if (room.amenities && room.amenities.length) {
      var amenities = el('div', 'amenities');
      room.amenities.forEach(function (a) { amenities.appendChild(el('span', 'amenity', a)); });
      body.appendChild(amenities);
    }

    var foot = el('div', 'room-foot');
    var price = el('div');
    price.appendChild(el('div', 'price-total', money(rate * nights)));
    price.appendChild(el('div', 'price-break',
      money(rate) + ' × ' + nights + (nights === 1 ? ' night' : ' nights') + ' · accommodation only'));
    foot.appendChild(price);

    // "Request this cottage" on a standard room is a small lie about what
    // the patient is asking for.
    var noun = type === 'suite' ? 'suite' : type === 'cottage' ? 'cottage' : 'room';
    var choose = el('button', 'btn btn-primary', 'Request this ' + noun);
    choose.type = 'button';
    choose.addEventListener('click', function () { openRequest(room, kind.length, nights); });
    foot.appendChild(choose);

    body.appendChild(foot);
    card.appendChild(body);
    return card;
  }

  // ── The request itself ────────────────────────────────────

  var selectedRoom = null;
  var lastFocused = null;
  var modal = $('bookingModal');
  var panel = $('modalPanel');

  function closeModal() {
    modal.classList.remove('open');
    clear(panel);
    if (lastFocused) lastFocused.focus();
  }

  modal.addEventListener('click', function (event) {
    if (event.target === modal) closeModal();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && modal.classList.contains('open')) closeModal();
  });

  /**
   * Opens the request form.
   *
   * Called "request", and the button says so. The previous wording —
   * "Complete Your Booking", "Confirm Booking — ₹91,000" — promised
   * something the hospital deliberately does not do at this step, and the
   * next screen then had to explain that nothing was confirmed.
   */
  function openRequest(room, freeCount, nights) {
    selectedRoom = room;
    lastFocused = document.activeElement;
    clear(panel);

    var head = el('div', 'modal-head');
    var titles = el('div');
    var h2 = el('h2', null, 'Request a ' + String(room.category_name || 'room').toLowerCase());
    h2.id = 'modalTitle';
    titles.appendChild(h2);
    titles.appendChild(el('p', null, 'A physician reviews this before anything is held.'));
    head.appendChild(titles);
    var close = el('button', 'modal-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeModal);
    head.appendChild(close);
    panel.appendChild(head);

    var summary = el('div', 'summary');
    summary.appendChild(summaryRow(room.category_name || 'Room',
      freeCount === 1 ? 'last one free' : freeCount + ' free'));
    summary.appendChild(summaryRow(longDate(lastSearch.checkIn) + ' → ' + longDate(lastSearch.checkOut),
      nights + (nights === 1 ? ' night' : ' nights')));
    summary.appendChild(summaryRow('Accommodation',
      money(room.rate_inr) + ' × ' + nights, true));
    summary.appendChild(summaryRow('Estimated', money(room.rate_inr * nights), true));
    panel.appendChild(summary);

    var form = document.createElement('form');
    form.id = 'requestForm';
    form.noValidate = true;
    form.innerHTML = [
      '<div class="grid grid-2">',
      '  <div class="field"><label for="rqName">Full name <span class="field-required">*</span></label>',
      '    <input type="text" id="rqName" name="guest_name" autocomplete="name" required></div>',
      '  <div class="field"><label for="rqEmail">Email <span class="field-required">*</span></label>',
      '    <input type="email" id="rqEmail" name="guest_email" autocomplete="email" required></div>',
      '  <div class="field"><label for="rqPhone">Phone <span class="field-required">*</span></label>',
      '    <input type="tel" id="rqPhone" name="guest_phone" autocomplete="tel" required placeholder="Include your country code"></div>',
      '  <div class="field"><label for="rqCountry">Country <span class="field-required">*</span></label>',
      '    <select id="rqCountry" name="guest_country" required></select></div>',
      '</div>',
      '<div class="field" style="margin-top:1rem">',
      '  <label for="rqCondition">What are you seeking treatment for? <span class="field-required">*</span></label>',
      '  <textarea id="rqCondition" name="health_condition" rows="3" required',
      '            placeholder="Your main complaint and roughly how long you have had it."></textarea>',
      '  <span class="field-hint">This is what the physician reads first.</span>',
      '</div>',
      '<div class="field" style="margin-top:1rem">',
      '  <label for="rqMedication">Medication you are currently taking</label>',
      '  <textarea id="rqMedication" name="current_medication" rows="2"',
      '            placeholder="Names and doses if you know them."></textarea>',
      '  <span class="field-hint">Do not stop anything before speaking to a physician.</span>',
      '</div>',
      '<div class="field" style="margin-top:1rem">',
      '  <label for="rqNotes">Anything else we should know</label>',
      '  <textarea id="rqNotes" name="special_requests" rows="2"',
      '            placeholder="Mobility, dietary restrictions, a companion travelling with you."></textarea>',
      '</div>',
      '<div id="rqError" style="margin-top:1rem"></div>',
      '<label class="consent" style="margin-top:1rem">',
      '  <input type="checkbox" id="rqConsent" required>',
      '  <span>I agree that Vaidyagrama may hold the health information above in order to',
      '  assess this request, and may contact me about it.</span>',
      '</label>',
      '<button type="submit" class="btn btn-primary" style="width:100%;margin-top:1.1rem">Send request</button>',
      '<p class="field-hint" style="text-align:center;margin-top:0.7rem">',
      '  No payment is taken now, and no room is held until a physician has reviewed this.',
      '</p>'
    ].join('\n');

    panel.appendChild(form);
    fillCountries($('rqCountry'));
    form.addEventListener('submit', submitRequest);

    modal.classList.add('open');
    $('rqName').focus();
  }

  function summaryRow(left, right, isTotal) {
    var row = el('div', 'summary-row' + (isTotal ? ' total' : ''));
    row.appendChild(el('span', null, left));
    row.appendChild(el('span', null, right));
    return row;
  }

  async function submitRequest(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector('button[type="submit"]');

    var payload = {
      // The room the patient chose. Its absence used to make the API
      // reject every submission the form had ever made.
      room_id: selectedRoom && selectedRoom.id,
      guest_name: $('rqName').value.trim(),
      guest_email: $('rqEmail').value.trim(),
      guest_phone: $('rqPhone').value.trim(),
      guest_country: $('rqCountry').value,
      check_in_date: lastSearch.checkIn,
      check_out_date: lastSearch.checkOut,
      adults: parseInt($('adults').value, 10),
      children: parseInt($('children').value, 10),
      health_condition: $('rqCondition').value.trim(),
      special_requests: [
        $('rqMedication').value.trim() ? 'Current medication: ' + $('rqMedication').value.trim() : '',
        $('rqNotes').value.trim()
      ].filter(Boolean).join('\n'),
      source: 'website'
    };

    if (!payload.guest_name || !payload.guest_email || !payload.guest_phone) {
      showError('rqError', 'Please give us your name, email and a phone number.');
      return;
    }
    if (!payload.guest_country) {
      showError('rqError', 'Please choose your country.');
      return;
    }
    if (!payload.health_condition) {
      showError('rqError', 'Please tell us what you are seeking treatment for.');
      return;
    }
    if (!$('rqConsent').checked) {
      showError('rqError', 'Please confirm we may hold this information in order to assess your request.');
      return;
    }
    showError('rqError', null);

    button.disabled = true;
    button.textContent = 'Sending…';

    try {
      var response = await fetch(API_BASE + '/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not send that request.');
      showRequestReceived(result);
    } catch (err) {
      showError('rqError', err.message + ' You can also reach admissions on +91 422 2364200.');
      button.disabled = false;
      button.textContent = 'Send request';
    }
  }

  /**
   * A stay here is a clinical admission, not a hotel reservation. This
   * screen says "received", never "confirmed", because a physician has
   * not yet seen it — and telling a patient their admission is secured
   * while it is still under review is not something a hospital can do.
   */
  function showRequestReceived(result) {
    clear(panel);
    var done = el('div', 'done');
    done.appendChild(el('div', 'done-mark', '✓'));
    var h2 = el('h2', null, 'Request received');
    h2.id = 'modalTitle';
    done.appendChild(h2);
    done.appendChild(el('p', null,
      'Thank you. Admissions will read this and a physician will review whether treatment ' +
      'here suits your condition, and for how long. We usually reply within a working day.'));

    if (result.booking_reference) {
      var ref = el('div', 'reference');
      ref.appendChild(document.createTextNode('Your reference'));
      ref.appendChild(el('strong', null, result.booking_reference));
      done.appendChild(ref);
    }

    done.appendChild(el('p', null,
      'The room is not held and nothing has been charged. Please quote your reference ' +
      'if you write or call.'));

    var again = el('button', 'btn btn-quiet', 'Close');
    again.type = 'button';
    again.style.marginTop = '1.2rem';
    again.addEventListener('click', function () { closeModal(); location.reload(); });
    done.appendChild(again);

    panel.appendChild(done);
    again.focus();
  }

  // ── Consultations ─────────────────────────────────────────

  var physiciansLoaded = false;

  async function loadPhysicians() {
    if (physiciansLoaded) return;
    var select = $('doctorSelect');
    try {
      var response = await fetch(API_BASE + '/doctors');
      var list = await response.json();
      clear(select);
      select.appendChild(new Option('Choose a physician', ''));
      (list || []).forEach(function (doctor) {
        select.appendChild(new Option(doctor.full_name, doctor.id));
      });
      // Kept so the hint can name what each vaidya treats and speaks.
      select.dataset.detail = JSON.stringify((list || []).reduce(function (acc, d) {
        acc[d.id] = [(d.specializations || []).join(', '), d.languages].filter(Boolean).join(' · ');
        return acc;
      }, {}));
      physiciansLoaded = true;
    } catch (err) {
      clear(select);
      select.appendChild(new Option('Could not load physicians', ''));
    }
  }

  $('doctorSelect').addEventListener('change', function () {
    var detail = {};
    try { detail = JSON.parse(this.dataset.detail || '{}'); } catch (e) { detail = {}; }
    $('doctorHint').textContent = detail[this.value] || '';
    loadSlots();
  });
  $('consultDate').addEventListener('change', loadSlots);

  var chosenSlot = null;

  async function loadSlots() {
    var doctorId = $('doctorSelect').value;
    var date = $('consultDate').value;
    var area = $('slotArea');
    chosenSlot = null;
    clear(area);

    if (!doctorId || !date) {
      area.appendChild(el('span', 'field-hint', 'Choose a physician and a date first.'));
      return;
    }

    area.appendChild(el('span', 'field-hint', 'Looking…'));
    try {
      var response = await fetch(API_BASE + '/doctors/' + encodeURIComponent(doctorId) +
        '/availability?date=' + encodeURIComponent(date));
      var data = await response.json();
      clear(area);

      if (!data.available || !(data.slots || []).length) {
        area.appendChild(el('span', 'field-hint', 'Nothing free that day. Try another date.'));
        return;
      }

      var grid = el('div', 'slot-grid');
      data.slots.forEach(function (time) {
        var slot = el('button', 'slot', time);
        slot.type = 'button';
        slot.setAttribute('aria-pressed', 'false');
        slot.addEventListener('click', function () {
          chosenSlot = time;
          grid.querySelectorAll('.slot').forEach(function (s) { s.setAttribute('aria-pressed', 'false'); });
          slot.setAttribute('aria-pressed', 'true');
        });
        grid.appendChild(slot);
      });
      area.appendChild(grid);
      area.appendChild(el('span', 'field-hint', 'Times are India Standard Time (GMT+5:30).'));
    } catch (err) {
      clear(area);
      area.appendChild(el('span', 'field-hint', 'Could not load times. Please try again.'));
    }
  }

  $('consultationForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = event.currentTarget.querySelector('button[type="submit"]');

    var payload = {
      guest_name: $('guestName').value.trim(),
      guest_email: $('guestEmail').value.trim(),
      guest_phone: $('guestPhone').value.trim(),
      guest_country: $('guestCountry').value,
      doctor_id: $('doctorSelect').value,
      consultation_type_id: $('consultationType').value,
      consultation_date: $('consultDate').value,
      start_time: chosenSlot,
      chief_complaint: $('healthConcern').value.trim(),
      platform: 'Google Meet'
    };

    if (!payload.guest_name || !payload.guest_email || !payload.guest_phone) {
      showError('consultationError', 'Please give us your name, email and a phone number.');
      return;
    }
    if (!payload.doctor_id) { showError('consultationError', 'Please choose a physician.'); return; }
    if (!payload.consultation_date || !payload.start_time) {
      showError('consultationError', 'Please choose a date and a time.');
      return;
    }
    if (!payload.chief_complaint) {
      showError('consultationError', 'Please tell the physician what you would like to discuss.');
      return;
    }
    showError('consultationError', null);

    button.disabled = true;
    button.textContent = 'Sending…';

    try {
      var response = await fetch(API_BASE + '/consultations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not request that consultation.');

      var results = $('results');
      clear(results);
      var card = el('div', 'card');
      card.appendChild(el('h2', null, 'Consultation requested'));
      card.appendChild(el('p', 'card-lede',
        'We will confirm the time and send you a meeting link. If the physician is not free ' +
        'at that hour we will offer you the nearest one.'));
      if (result.reference) {
        var ref = el('div', 'reference');
        ref.appendChild(document.createTextNode('Your reference'));
        ref.appendChild(el('strong', null, result.reference));
        card.appendChild(ref);
      }
      card.appendChild(el('p', 'field-hint',
        'Need to change it? Call +91 422 2364200 and quote your reference.'));
      results.appendChild(card);
      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
      event.currentTarget.reset();
      chosenSlot = null;
      clear($('slotArea'));
    } catch (err) {
      showError('consultationError', err.message + ' You can also call +91 422 2364200.');
    } finally {
      button.disabled = false;
      button.textContent = 'Request this consultation';
    }
  });

  // ── Free chat ─────────────────────────────────────────────

  $('freeForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector('button[type="submit"]');

    var payload = {
      guest_name: $('freeName').value.trim(),
      guest_email: $('freeEmail').value.trim(),
      guest_phone: $('freePhone').value.trim(),
      guest_country: $('freeCountry').value,
      health_issue_summary: $('freeHealth').value.trim()
    };

    if (!payload.guest_name || !payload.guest_email) {
      showError('freeError', 'Please give us your name and an email address.');
      return;
    }
    if (!payload.health_issue_summary) {
      showError('freeError', 'Please tell us briefly what is going on.');
      return;
    }
    showError('freeError', null);

    button.disabled = true;
    button.textContent = 'Sending…';

    try {
      var response = await fetch(API_BASE + '/free-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not send that request.');

      var results = $('results');
      clear(results);
      var card = el('div', 'card');
      card.appendChild(el('h2', null, 'We will be in touch'));
      card.appendChild(el('p', 'card-lede',
        'Someone from admissions will write to arrange a time for your fifteen minutes, ' +
        'usually within a working day. There is nothing to pay and nothing to prepare.'));
      card.appendChild(el('p', 'field-hint',
        'If this is urgent, call +91 422 2364200. If it is a medical emergency, ' +
        'contact your local emergency service instead.'));
      results.appendChild(card);
      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.reset();
    } catch (err) {
      showError('freeError', err.message + ' You can also call +91 422 2364200.');
    } finally {
      button.disabled = false;
      button.textContent = 'Request a chat';
    }
  });

  // ── Start ─────────────────────────────────────────────────

  // Most patients come alone, so one adult is the honest default. The
  // form previously opened on "2 Adults", which quietly filtered the
  // single rooms out of every first search.
  fillCount($('adults'), 1, 8, 'adult', 'adults', null, 1);
  fillCount($('children'), 0, 6, 'child', 'children', 'No children', 0);
  fillCountries($('guestCountry'));
  fillCountries($('freeCountry'));

  var today = isoToday();
  checkIn.min = today;
  checkOut.min = today;
  $('consultDate').min = today;

  selectTab('stay', false);
})();
