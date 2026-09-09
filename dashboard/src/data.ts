// ============================================================
// MOCK DATA (used when API is unavailable)
// ============================================================

export const CASES = [
  { id:'C001', name:'Margaret Sullivan', country:'🇬🇧 UK', city:'London', gender:'Female', condition:'Chronic back pain', status:'new_inquiry', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'WEBSITE', lastMsg:'2 mins ago', initials:'MS', color:'#8957e5', room_number:null, rate_per_day:null, sla_breached:true },
  { id:'C002', name:'Rolf Bauer', country:'🇩🇪 DE', city:'Munich', gender:'Male', condition:'Stress & burnout', status:'qualified_inquiry', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'GOOGLE', lastMsg:'14 mins ago', initials:'RB', color:'#1f6feb', room_number:null, rate_per_day:null, sla_breached:false },
  { id:'C003', name:'Priya Mehta', country:'🇺🇸 US', city:'New York', gender:'Female', condition:'Weight management', status:'awaiting_payment', priority:'HIGH', persona:'CONSULTATION FIRST', channel:'Email', referral_source:'OLD_PATIENT', lastMsg:'1 hr ago', initials:'PM', color:'#d29922', room_number:null, rate_per_day:null, sla_breached:false },
  { id:'C004', name:'Akira Tanaka', country:'🇯🇵 JP', city:'Tokyo', gender:'Male', condition:'Psoriasis', status:'booking_confirmed', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'VAIDYA_REFERRAL', lastMsg:'3 hrs ago', initials:'AT', color:'#238636', room_number:'Cottage 5', rate_per_day:6500, sla_breached:false },
  { id:'C005', name:'Sophie Laurent', country:'🇫🇷 FR', city:'Paris', gender:'Female', condition:'Enquiring about programs', status:'new_inquiry', priority:'MEDIUM', persona:'GENERAL AYURVEDA INTEREST', channel:'Email', referral_source:'SOCIAL_MEDIA', lastMsg:'5 hrs ago', initials:'SL', color:'#da3633', room_number:null, rate_per_day:null, sla_breached:false },
  { id:'C006', name:'Chen Wei', country:'🇸🇬 SG', city:'Singapore', gender:'Male', condition:'Joint inflammation', status:'consultation_scheduled', priority:'MEDIUM', persona:'CONSULTATION FIRST', channel:'WhatsApp', referral_source:'DIRECT', lastMsg:'8 hrs ago', initials:'CW', color:'#1f6feb', room_number:null, rate_per_day:null, sla_breached:false },
  { id:'C007', name:'Fatima Al-Rashid', country:'🇦🇪 UAE', city:'Dubai', gender:'Female', condition:'Diabetes management', status:'awaiting_travel_details', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'TRAVEL_OPERATOR', lastMsg:'Yesterday', initials:'FA', color:'#d29922', room_number:'Suite 2', rate_per_day:9000, sla_breached:false },
  { id:'C008', name:'Carlos Mendoza', country:'🇲🇽 MX', city:'Mexico City', gender:'Male', condition:'Panchakarma interest', status:'new_inquiry', priority:'LOW', persona:'PRICE COMPARISON', channel:'WEBSITE_FORM', referral_source:'WEBSITE', lastMsg:'Yesterday', initials:'CM', color:'#8957e5', room_number:null, rate_per_day:null, sla_breached:true },
  { id:'C009', name:'Anke Petersen', country:'🇩🇪 DE', city:'Berlin', gender:'Female', condition:'Arthritis', status:'taxi_booked', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'OLD_PATIENT', lastMsg:'2 days ago', initials:'AP', color:'#238636', room_number:'Cottage 3', rate_per_day:6500, sla_breached:false },
  { id:'C010', name:'James Wright', country:'🇦🇺 AU', city:'Melbourne', gender:'Male', condition:'Chronic fatigue', status:'treatment_stay', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'GOOGLE', lastMsg:'3 days ago', initials:'JW', color:'#1f6feb', room_number:'Cottage 8', rate_per_day:6500, sla_breached:false },
  { id:'C011', name:'Keiko Yamamoto', country:'🇯🇵 JP', city:'Osaka', gender:'Female', condition:'Skin condition', status:'discharged', priority:'MEDIUM', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'VAIDYA_REFERRAL', lastMsg:'1 week ago', initials:'KY', color:'#d29922', room_number:'Cottage 1', rate_per_day:6500, sla_breached:false },
  { id:'C012', name:'Maria Torres', country:'🇪🇸 ES', city:'Madrid', gender:'Female', condition:'Rejuvenation', status:'post_discharge_followup', priority:'LOW', persona:'LONG TERM PLANNING', channel:'Email', referral_source:'DIRECT', lastMsg:'2 weeks ago', initials:'MT', color:'#8957e5', room_number:'Suite 1', rate_per_day:9000, sla_breached:false },
];

export const DRAFT_APPROVALS = [
  { id:'D001', caseId:'C001', patient:'Margaret Sullivan', country:'🇬🇧 UK', condition:'Chronic back pain', priority:'HIGH', persona:'SERIOUS ADMISSION', generated:'5 mins ago', draft:`Dear Margaret,\n\nThank you for reaching out to Vaidyagrama Ayurveda Healing Village.\n\nWe understand you are seeking relief from chronic back pain. Our experienced Ayurvedic physicians would be delighted to help.\n\nTo better assist you, please share:\n• Preferred arrival dates\n• Duration of stay\n• Any previous Ayurvedic treatments\n• Medical reports if available\n\nWith warmth,\nVaidyagrama Admissions Team`, tags:['Intake Form Triggered','High Confidence','SLA: Reply Due'] },
  { id:'D002', caseId:'C002', patient:'Rolf Bauer', country:'🇩🇪 DE', condition:'Stress & burnout', priority:'HIGH', persona:'SERIOUS ADMISSION', generated:'22 mins ago', draft:`Dear Rolf,\n\nWarm greetings from Vaidyagrama!\n\nBurnout and stress are deeply impactful conditions, and Ayurveda offers profound tools for restoration.\n\nWe have availability in April and May, and a stay of 14–21 days is generally recommended.\n\nWith warmth,\nVaidyagrama Admissions Team`, tags:['Qualified Lead','Follow-up #2'] },
  { id:'D003', caseId:'C005', patient:'Sophie Laurent', country:'🇫🇷 FR', condition:'General inquiry', priority:'MEDIUM', persona:'GENERAL AYURVEDA INTEREST', generated:'3 hrs ago', draft:`Dear Sophie,\n\nThank you for your kind message. Vaidyagrama is an authentic Ayurveda healing village in Coimbatore, South India offering classical Panchakarma treatments and personalised dietary care.\n\nWith warmth,\nVaidyagrama Admissions Team`, tags:['Low Urgency','Informational'] },
];

export const PAYMENTS = [
  { id:'P001', patient:'Akira Tanaka', country:'🇯🇵 JP', amount:'₹45,000', currency:'INR', ref:'UTR892341700891', method:'Wire Transfer', confidence:0.96, detected:'3 hrs ago', status:'DETECTED' },
  { id:'P002', patient:'Priya Mehta', country:'🇺🇸 US', amount:'₹62,500', currency:'INR', ref:'PMNT-2026-0311-889', method:'Bank Transfer', confidence:0.82, detected:'1 hr ago', status:'DETECTED' },
  { id:'P003', patient:'Fatima Al-Rashid', country:'🇦🇪 UAE', amount:'$1,200', currency:'USD', ref:'PP-TXN-20260310-4421', method:'PayPal', confidence:0.78, detected:'Yesterday', status:'DETECTED' },
];

export const CONSULTATIONS = [
  { id:'CON001', name:'Chen Wei', country:'🇸🇬 SG', vaidya:'Dr. Ramesh K.', scheduled:'Mar 15, 2026 · 10:00 AM IST', duration:30, mode:'ZOOM', status:'SCHEDULED', fee:'₹2,000', fee_collected:false, meeting_link:'https://zoom.us/j/123456', notes:'' },
  { id:'CON002', name:'Akira Tanaka', country:'🇯🇵 JP', vaidya:'Dr. Suresh M.', scheduled:'Mar 5, 2026 · 2:00 PM IST', duration:30, mode:'WHATSAPP_VIDEO', status:'COMPLETED', fee:'₹2,000', fee_collected:true, meeting_link:'', notes:'Psoriasis assessment complete. 21-day stay recommended.' },
  { id:'CON003', name:'Fatima Al-Rashid', country:'🇦🇪 UAE', vaidya:'Dr. Ramesh K.', scheduled:'Mar 4, 2026 · 11:00 AM IST', duration:30, mode:'GOOGLE_MEET', status:'COMPLETED', fee:'₹2,000', fee_collected:true, meeting_link:'', notes:'28-day Diabetes Care program recommended.' },
];

export const TAXI_BOOKINGS = [
  { id:'T001', patient:'Anke Petersen', country:'🇩🇪 DE', phone:'+49 170 1234567', pickup:'Coimbatore Airport', flight:'LH1234 → AI 9876', arrival:'Mar 14, 2026 · 14:30 IST', driver:'Rajesh Kumar', driverPhone:'+91 98765 43210', status:'booked', fare:'₹1,300 (~$20)', distance:'34 km · ~1 hour' },
  { id:'T002', patient:'Akira Tanaka', country:'🇯🇵 JP', phone:'+81 90 1234 5678', pickup:'Coimbatore Airport', flight:'SQ528', arrival:'Mar 20, 2026 · 16:15 IST', driver:null, driverPhone:null, status:'requested', fare:'₹1,300 (~$20)', distance:'34 km · ~1 hour' },
  { id:'T003', patient:'Fatima Al-Rashid', country:'🇦🇪 UAE', phone:'+971 50 123 4567', pickup:'Cochin/Kochi Airport', flight:'EK 528', arrival:'Mar 22, 2026 · 10:00 IST', driver:null, driverPhone:null, status:'requested', fare:'₹5,000 (~$75)', distance:'141 km · ~3-4 hours' },
];

export const OCCUPANCY = [
  { id:'OC001', name:'James Wright', country:'🇦🇺 AU', room:'Cottage 8', checkIn:'Mar 5, 2026', checkOut:'—', rate:6500, discount:0, days:7, revenue:45500 },
  { id:'OC002', name:'Keiko Yamamoto', country:'🇯🇵 JP', room:'Cottage 1', checkIn:'Feb 15, 2026', checkOut:'Mar 8, 2026', rate:6500, discount:5, days:21, revenue:129675 },
  { id:'OC003', name:'Maria Torres', country:'🇪🇸 ES', room:'Suite 1', checkIn:'Feb 1, 2026', checkOut:'Feb 28, 2026', rate:9000, discount:0, days:27, revenue:243000 },
  { id:'OC004', name:'Anke Petersen', country:'🇩🇪 DE', room:'Cottage 3', checkIn:'Mar 14, 2026', checkOut:'—', rate:6500, discount:0, days:null, revenue:null },
];

export const FOLLOWUPS = [
  { id:'FU001', name:'Keiko Yamamoto', country:'🇯🇵 JP', email:'keiko@example.com', type:'WELFARE_CHECK', scheduled:'Mar 15, 2026', status:'PENDING', content:'Welfare check — discharged 7 days ago', forwarded_to:'' },
  { id:'FU002', name:'Maria Torres', country:'🇪🇸 ES', email:'maria@example.com', type:'ANNUAL_REMINDER', scheduled:'Feb 1, 2027', status:'PENDING', content:'Annual treatment reminder — last stay Feb 2026', forwarded_to:'' },
  { id:'FU003', name:'Keiko Yamamoto', country:'🇯🇵 JP', email:'keiko@example.com', type:'MEDICINE_REQUEST', scheduled:'Mar 12, 2026', status:'SENT', content:'Continue herbal medicine prescription', forwarded_to:'Pharmacy / Dr. Suresh M.' },
];

export const STAFF = [
  { id:'S001', name:'Dr. Ramesh K.', email:'ramesh@vaidyagrama.com', phone:'+91 99999 11111', role:'Medical Director', department:'Medical', is_active:true },
  { id:'S002', name:'Dr. Suresh M.', email:'suresh@vaidyagrama.com', phone:'+91 99999 22222', role:'Medical Officer', department:'Medical', is_active:true },
  { id:'S003', name:'Priya Nair', email:'priya@vaidyagrama.com', phone:'+91 99999 33333', role:'Admissions Lead', department:'Admissions', is_active:true },
  { id:'S004', name:'Lakshmi R.', email:'lakshmi@vaidyagrama.com', phone:'+91 99999 44444', role:'Patient Relations', department:'Admissions', is_active:true },
  { id:'S005', name:'Rajan P.', email:'rajan@vaidyagrama.com', phone:'+91 99999 55555', role:'Accounts Manager', department:'Accounts', is_active:true },
  { id:'S006', name:'Sita K.', email:'sita@vaidyagrama.com', phone:'+91 99999 66666', role:'Reception Lead', department:'Reception', is_active:true },
];

export const NOTIFICATIONS = [
  { id:'N001', type:'sla_breach', title:'⚠️ SLA Breach: Carlos Mendoza', body:'No response in 14 hours.', is_read:false, sent_at:'2 hrs ago' },
  { id:'N002', type:'payment_detected', title:'💳 Payment: Akira Tanaka', body:'₹45,000 wire transfer detected.', is_read:false, sent_at:'3 hrs ago' },
  { id:'N003', type:'upcoming_arrival', title:'🏥 Arrival tomorrow: Anke Petersen', body:'Flight LH1234, 14:30 IST. Taxi booked.', is_read:false, sent_at:'1 hr ago' },
  { id:'N004', type:'followup_due', title:'📬 Follow-up due: Keiko Yamamoto', body:'Welfare check email due.', is_read:false, sent_at:'Today' },
  { id:'N005', type:'consultation_scheduled', title:'🩺 Consultation: Chen Wei', body:'Zoom with Dr. Ramesh K., Mar 15, 10:00 AM.', is_read:true, sent_at:'Yesterday' },
];

export const TEMPLATES = [
  { id:'TPL001', name:'Initial Inquiry Response', category:'Inquiry', subject:'Welcome to Vaidyagrama', body:'Dear {{patient_name}},\n\nThank you for reaching out to Vaidyagrama...', is_active:true },
  { id:'TPL002', name:'Post-Booking Info Email', category:'Booking', subject:'Your Upcoming Stay at Vaidyagrama', body:'Dear {{patient_name}},\n\nWe are delighted to confirm your booking...', is_active:true },
  { id:'TPL003', name:'Post-Discharge Welfare Check', category:'Follow-up', subject:'How Are You Feeling?', body:'Dear {{patient_name}},\n\nWe hope you continue to feel the benefits of your stay...', is_active:true },
  { id:'TPL004', name:'Annual Treatment Reminder', category:'Follow-up', subject:'Time for Your Annual Renewal?', body:'Dear {{patient_name}},\n\nA year has passed since your last healing stay...', is_active:true },
  { id:'TPL005', name:'Rate & Advance Info (Internal)', category:'Internal', subject:'Rate and Advance — {{patient_name}}', body:'Patient: {{patient_name}}\nRoom: {{room_number}}\nRate: ₹{{rate_per_day}}/day\nAdvance: ₹{{advance_amount}}...', is_active:true },
];

export const AUTOMATIONS = [
  { id:'AUT001', name:'SLA Breach Alert', trigger:'No response within 12 hours', status:true, runs:3, last_run:'2 hrs ago' },
  { id:'AUT002', name:'Post-Discharge Welfare Email', trigger:'7 days after discharge', status:true, runs:1, last_run:'1 week ago' },
  { id:'AUT003', name:'Arrival Day Notification', trigger:'1 day before arrival', status:true, runs:5, last_run:'Yesterday' },
  { id:'AUT004', name:'Payment Detection Alert', trigger:'Payment signal detected', status:true, runs:8, last_run:'3 hrs ago' },
  { id:'AUT005', name:'Annual Treatment Reminder', trigger:'1 year after discharge', status:true, runs:0, last_run:'Never' },
  { id:'AUT006', name:'Consultation Reminder', trigger:'30 mins before consultation', status:true, runs:3, last_run:'1 week ago' },
];

export const INTEGRATIONS = [
  { id:'INT001', name:'Gmail / Email', icon:'📧', service:'gmail', status:'connected', detail:'healing@punarnava.org', is_active:true },
  { id:'INT002', name:'WhatsApp Business', icon:'💬', service:'whatsapp', status:'connected', detail:'+91 95855 27525', is_active:true },
  { id:'INT003', name:'Checkfront Booking', icon:'📅', service:'checkfront', status:'connected', detail:'vaidyagrama.checkfront.com', is_active:true },
  { id:'INT004', name:'OpenAI (GPT-4o)', icon:'🤖', service:'openai', status:'connected', detail:'gpt-4o model', is_active:true },
  { id:'INT005', name:'Exotel (Phone/Toll-Free)', icon:'📞', service:'exotel', status:'not_configured', detail:'1800 123 2230', is_active:false },
  { id:'INT006', name:'PayPal', icon:'💳', service:'paypal', status:'not_configured', detail:'Payment gateway', is_active:false },
];

export const SETTINGS = [
  { key:'sla_response_hours', label:'SLA Response Time', value:'12', unit:'hours', description:'Max allowed hours for first reply before SLA breach alert' },
  { key:'auto_followup_days', label:'Post-Discharge Follow-up', value:'7', unit:'days', description:'Days after discharge to automatically schedule welfare check' },
  { key:'annual_reminder_enabled', label:'Annual Reminders', value:'true', unit:'', description:'Send annual treatment reminder emails to past patients' },
  { key:'default_currency', label:'Default Currency', value:'INR', unit:'', description:'Default currency for all payment records' },
  { key:'taxi_reminder_hours', label:'Taxi Confirmation Reminder', value:'3', unit:'hours before arrival', description:'Send taxi confirmation message to patient this many hours before arrival' },
];

export const INSIGHTS_DATA = {
  conditions: [
    { label:'Back/Joint Pain', value:31 },{ label:'Stress/Burnout', value:24 },
    { label:'Diabetes Mgmt.', value:18 },{ label:'Psoriasis/Skin', value:14 },{ label:'Weight Mgmt.', value:13 },
  ],
  countries: [
    { label:'United Kingdom', value:22 },{ label:'Germany', value:18 },{ label:'United States', value:17 },
    { label:'UAE', value:14 },{ label:'Singapore', value:11 },{ label:'France', value:9 },{ label:'Other', value:9 },
  ],
  conversionStages: [
    { label:'Inquiries', count:58, color:'#1f6feb' },{ label:'Qualified', count:34, color:'#8957e5' },
    { label:'Awaiting Payment', count:19, color:'#d29922' },{ label:'Payment Received', count:11, color:'#238636' },
    { label:'Booking Confirmed', count:8, color:'#2ea043' },
  ],
  referrals: [
    { label:'Website', value:28 },{ label:'Google', value:22 },{ label:'Old Patient', value:18 },
    { label:'Vaidya Referral', value:14 },{ label:'Social Media', value:10 },{ label:'Travel Operator', value:6 },
  ],
  avgStay: 18.4,
  avgResponseHrs: 4.2,
  slaBreaches: 3,
};

export const AUDIT_LOGS = [
  { id:'A001', action:'message_processed', actor:'AI System', actorType:'AI', caseId:'C001', patient:'Margaret Sullivan', details:'SERIOUS ADMISSION / HIGH', time:'2 mins ago', icon:'🤖' },
  { id:'A002', action:'sla_breach', actor:'System', actorType:'SYSTEM', caseId:'C008', patient:'Carlos Mendoza', details:'No response in 14 hours', time:'2 hrs ago', icon:'⚠️' },
  { id:'A003', action:'draft_approved', actor:'Admissions Lead', actorType:'STAFF', caseId:'C002', patient:'Rolf Bauer', details:'Draft edited and approved. Learning loop stored.', time:'14 mins ago', icon:'✅' },
  { id:'A004', action:'payment_detected', actor:'AI System', actorType:'AI', caseId:'C004', patient:'Akira Tanaka', details:'UTR892341700891 · Confidence: 96%', time:'3 hrs ago', icon:'💳' },
  { id:'A005', action:'consultation_scheduled', actor:'Priya Nair', actorType:'STAFF', caseId:'C006', patient:'Chen Wei', details:'Zoom with Dr. Ramesh K., Mar 15 10:00 AM', time:'4 hrs ago', icon:'🩺' },
  { id:'A006', action:'taxi_requested', actor:'AI System', actorType:'SYSTEM', caseId:'C009', patient:'Anke Petersen', details:'Coimbatore Airport · Flight LH1234', time:'1 day ago', icon:'🚕' },
  { id:'A007', action:'discharge', actor:'Medical Team', actorType:'STAFF', caseId:'C011', patient:'Keiko Yamamoto', details:'21-day stay completed', time:'7 days ago', icon:'🏥' },
  { id:'A008', action:'followup_sent', actor:'System', actorType:'SYSTEM', caseId:'C011', patient:'Keiko Yamamoto', details:'Welfare check email scheduled', time:'Today', icon:'📬' },
];
