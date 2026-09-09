/**
 * Mock Data — used when PostgreSQL is unavailable (dev/demo mode)
 * Comprehensive mock data covering all modules per System Prompt + SOP
 */

const now = new Date().toISOString();

const CASES = [
  { id:'C001', name:'Margaret Sullivan', country:'🇬🇧 UK', city:'London', gender:'Female', condition:'Chronic back pain', status:'new_inquiry', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'WEBSITE', lastMsg:'2 mins ago', initials:'MS', color:'#8957e5', room_number:null, rate_per_day:null, sla_breached:false, first_response_at:null },
  { id:'C002', name:'Rolf Bauer', country:'🇩🇪 DE', city:'Munich', gender:'Male', condition:'Stress & burnout', status:'qualified_inquiry', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'GOOGLE', lastMsg:'14 mins ago', initials:'RB', color:'#1f6feb', room_number:null, rate_per_day:null, sla_breached:false, first_response_at:now },
  { id:'C003', name:'Priya Mehta', country:'🇺🇸 US', city:'New York', gender:'Female', condition:'Weight management', status:'awaiting_payment', priority:'HIGH', persona:'CONSULTATION FIRST', channel:'Email', referral_source:'OLD_PATIENT', lastMsg:'1 hr ago', initials:'PM', color:'#d29922', room_number:null, rate_per_day:null, sla_breached:false, first_response_at:now },
  { id:'C004', name:'Akira Tanaka', country:'🇯🇵 JP', city:'Tokyo', gender:'Male', condition:'Psoriasis', status:'booking_confirmed', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'VAIDYA_REFERRAL', lastMsg:'3 hrs ago', initials:'AT', color:'#238636', room_number:'Cottage 5', rate_per_day:6500, sla_breached:false, first_response_at:now },
  { id:'C005', name:'Sophie Laurent', country:'🇫🇷 FR', city:'Paris', gender:'Female', condition:'Enquiring about programs', status:'new_inquiry', priority:'MEDIUM', persona:'GENERAL AYURVEDA INTEREST', channel:'Email', referral_source:'SOCIAL_MEDIA', lastMsg:'5 hrs ago', initials:'SL', color:'#da3633', room_number:null, rate_per_day:null, sla_breached:false, first_response_at:null },
  { id:'C006', name:'Chen Wei', country:'🇸🇬 SG', city:'Singapore', gender:'Male', condition:'Joint inflammation', status:'consultation_scheduled', priority:'MEDIUM', persona:'CONSULTATION FIRST', channel:'WhatsApp', referral_source:'DIRECT', lastMsg:'8 hrs ago', initials:'CW', color:'#1f6feb', room_number:null, rate_per_day:null, sla_breached:false, first_response_at:now },
  { id:'C007', name:'Fatima Al-Rashid', country:'🇦🇪 UAE', city:'Dubai', gender:'Female', condition:'Diabetes management', status:'awaiting_travel_details', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'TRAVEL_OPERATOR', lastMsg:'Yesterday', initials:'FA', color:'#d29922', room_number:'Suite 2', rate_per_day:9000, sla_breached:false, first_response_at:now },
  { id:'C008', name:'Carlos Mendoza', country:'🇲🇽 MX', city:'Mexico City', gender:'Male', condition:'Panchakarma interest', status:'new_inquiry', priority:'LOW', persona:'PRICE COMPARISON', channel:'WEBSITE_FORM', referral_source:'WEBSITE', lastMsg:'Yesterday', initials:'CM', color:'#8957e5', room_number:null, rate_per_day:null, sla_breached:true, first_response_at:null },
  { id:'C009', name:'Anke Petersen', country:'🇩🇪 DE', city:'Berlin', gender:'Female', condition:'Arthritis', status:'taxi_booked', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'OLD_PATIENT', lastMsg:'2 days ago', initials:'AP', color:'#238636', room_number:'Cottage 3', rate_per_day:6500, sla_breached:false, first_response_at:now },
  { id:'C010', name:'James Wright', country:'🇦🇺 AU', city:'Melbourne', gender:'Male', condition:'Chronic fatigue', status:'treatment_stay', priority:'HIGH', persona:'SERIOUS ADMISSION', channel:'WhatsApp', referral_source:'GOOGLE', lastMsg:'3 days ago', initials:'JW', color:'#1f6feb', room_number:'Cottage 8', rate_per_day:6500, sla_breached:false, first_response_at:now },
  { id:'C011', name:'Keiko Yamamoto', country:'🇯🇵 JP', city:'Osaka', gender:'Female', condition:'Skin condition', status:'discharged', priority:'MEDIUM', persona:'SERIOUS ADMISSION', channel:'Email', referral_source:'VAIDYA_REFERRAL', lastMsg:'1 week ago', initials:'KY', color:'#d29922', room_number:'Cottage 1', rate_per_day:6500, sla_breached:false, first_response_at:now },
  { id:'C012', name:'Maria Torres', country:'🇪🇸 ES', city:'Madrid', gender:'Female', condition:'Rejuvenation', status:'post_discharge_followup', priority:'LOW', persona:'LONG TERM PLANNING', channel:'Email', referral_source:'DIRECT', lastMsg:'2 weeks ago', initials:'MT', color:'#8957e5', room_number:'Suite 1', rate_per_day:9000, sla_breached:false, first_response_at:now },
];

const DRAFTS = [
  { id:'D001', case_id:'C001', name:'Margaret Sullivan', country:'🇬🇧 UK', condition:'Chronic back pain', priority:'HIGH', persona:'SERIOUS ADMISSION', generated:'5 mins ago', ai_generated_content:'Dear Margaret,\n\nThank you for reaching out to Vaidyagrama Ayurveda Healing Village. We deeply appreciate your trust in us.\n\nWe understand that you are seeking relief from chronic back pain, and our team of experienced Ayurvedic physicians would be delighted to help you on your healing journey.\n\nTo better assist you, we would kindly request the following:\n• Your preferred arrival dates\n• Duration of stay you are considering\n• Any previous Ayurvedic treatments\n• Medical reports if available\n\nVaidyagrama Admissions Team', status:'PENDING', tags:['Intake Form Triggered','High Confidence','Availability: 3 rooms'] },
  { id:'D002', case_id:'C002', name:'Rolf Bauer', country:'🇩🇪 DE', condition:'Stress & burnout', priority:'HIGH', persona:'SERIOUS ADMISSION', generated:'22 mins ago', ai_generated_content:'Dear Rolf,\n\nWarm greetings from Vaidyagrama!\n\nBurnout and stress are deeply impactful conditions, and Ayurveda offers profound tools for restoration.\n\nWe have availability in April and May, and a stay of 14–21 days is generally recommended.\n\nCould you share your preferred dates?\n\nVaidyagrama Admissions Team', status:'PENDING', tags:['Qualified Lead','Follow-up #2'] },
  { id:'D003', case_id:'C005', name:'Sophie Laurent', country:'🇫🇷 FR', condition:'General inquiry', priority:'MEDIUM', persona:'GENERAL AYURVEDA INTEREST', generated:'3 hrs ago', ai_generated_content:'Dear Sophie,\n\nThank you for your kind message. Vaidyagrama is an authentic Ayurveda healing village set in Coimbatore, South India.\n\nWe offer classical Panchakarma treatments, yoga, and personalised dietary care.\n\nVaidyagrama Admissions Team', status:'PENDING', tags:['Low Urgency','Informational'] },
];

const PAYMENTS = [
  { id:'P001', patient:'Akira Tanaka', country:'🇯🇵 JP', amount:'₹45,000', currency:'INR', ref:'UTR892341700891', method:'Wire Transfer', confidence:0.96, detected:'3 hrs ago', status:'DETECTED' },
  { id:'P002', patient:'Priya Mehta', country:'🇺🇸 US', amount:'₹62,500', currency:'INR', ref:'PMNT-2026-0311-889', method:'Bank Transfer', confidence:0.82, detected:'1 hr ago', status:'DETECTED' },
  { id:'P003', patient:'Fatima Al-Rashid', country:'🇦🇪 UAE', amount:'$1,200', currency:'USD', ref:'PP-TXN-20260310-4421', method:'PayPal', confidence:0.78, detected:'Yesterday', status:'DETECTED' },
];

const TAXI = [
  { id:'T001', patient:'Anke Petersen', country:'🇩🇪 DE', phone:'+49 170 1234567', pickup:'Coimbatore Airport', flight:'LH1234 → AI 9876', arrival:'Mar 14, 2026 · 14:30 IST', driver:'Rajesh Kumar', driverPhone:'+91 98765 43210', status:'booked', fare:'₹1,300 (~$20)', distance:'34 km · ~1 hour', confirmed:false, dispatched:false },
  { id:'T002', patient:'Akira Tanaka', country:'🇯🇵 JP', phone:'+81 90 1234 5678', pickup:'Coimbatore Airport', flight:'SQ528', arrival:'Mar 20, 2026 · 16:15 IST', driver:null, driverPhone:null, status:'requested', fare:'₹1,300 (~$20)', distance:'34 km · ~1 hour', confirmed:false, dispatched:false },
  { id:'T003', patient:'Fatima Al-Rashid', country:'🇦🇪 UAE', phone:'+971 50 123 4567', pickup:'Cochin/Kochi Airport', flight:'EK 528', arrival:'Mar 22, 2026 · 10:00 IST', driver:null, driverPhone:null, status:'requested', fare:'₹5,000 (~$75)', distance:'141 km · ~3-4 hours', confirmed:false, dispatched:false },
];

const CONSULTATIONS = [
  { id:'CON001', case_id:'C006', patient_id:'P006', name:'Chen Wei', country:'🇸🇬 SG', vaidya_name:'Dr. Ramesh K.', scheduled_at:'2026-03-15T10:00:00+05:30', duration_minutes:30, mode:'ZOOM', status:'SCHEDULED', fee:2000, fee_collected:false, meeting_link:'https://zoom.us/j/123456', notes:null },
  { id:'CON002', case_id:'C004', patient_id:'P004', name:'Akira Tanaka', country:'🇯🇵 JP', vaidya_name:'Dr. Suresh M.', scheduled_at:'2026-03-05T14:00:00+05:30', duration_minutes:30, mode:'WHATSAPP_VIDEO', status:'COMPLETED', fee:2000, fee_collected:true, meeting_link:null, notes:'Psoriasis assessment complete. 21-day stay recommended.' },
  { id:'CON003', case_id:'C007', patient_id:'P007', name:'Fatima Al-Rashid', country:'🇦🇪 UAE', vaidya_name:'Dr. Ramesh K.', scheduled_at:'2026-03-04T11:00:00+05:30', duration_minutes:30, mode:'GOOGLE_MEET', status:'COMPLETED', fee:2000, fee_collected:true, meeting_link:null, notes:'Diabetes management plan discussed. 28-day stay recommended.' },
];

const OCCUPANCY = [
  { id:'OC001', patient_id:'P010', name:'James Wright', country:'🇦🇺 AU', room_number:'Cottage 8', check_in:'2026-03-05', check_out:null, rate_per_day:6500, discount_percent:0, days:7 },
  { id:'OC002', patient_id:'P011', name:'Keiko Yamamoto', country:'🇯🇵 JP', room_number:'Cottage 1', check_in:'2026-02-15', check_out:'2026-03-08', rate_per_day:6500, discount_percent:5, days:21 },
  { id:'OC003', patient_id:'P012', name:'Maria Torres', country:'🇪🇸 ES', room_number:'Suite 1', check_in:'2026-02-01', check_out:'2026-02-28', rate_per_day:9000, discount_percent:0, days:27 },
];

const OCCUPANCY_REPORT = { records: OCCUPANCY, total_revenue: 523250, total_patient_days: 55, record_count: 3 };

const FOLLOWUPS = [
  { id:'FU001', case_id:'C011', patient_id:'P011', name:'Keiko Yamamoto', country:'🇯🇵 JP', email:'keiko@example.com', followup_type:'WELFARE_CHECK', scheduled_date:'2026-03-15', status:'PENDING', content:'Welfare check — discharged 7 days ago' },
  { id:'FU002', case_id:'C012', patient_id:'P012', name:'Maria Torres', country:'🇪🇸 ES', email:'maria@example.com', followup_type:'ANNUAL_REMINDER', scheduled_date:'2027-02-01', status:'PENDING', content:'Annual treatment reminder — last stay Feb 2026' },
  { id:'FU003', case_id:'C011', patient_id:'P011', name:'Keiko Yamamoto', country:'🇯🇵 JP', email:'keiko@example.com', followup_type:'MEDICINE_REQUEST', scheduled_date:'2026-03-12', status:'SENT', content:'Patient requested continuation of herbal medicine prescription', forwarded_to:'Pharmacy / Dr. Suresh M.' },
];

const AUDIT = [
  { id:'A001', action_type:'message_processed', actor:'AI System', actor_type:'AI', case_id:'C001', patient:'Margaret Sullivan', details:JSON.stringify({detected:'SERIOUS ADMISSION / HIGH'}), created_at:now, icon:'🤖' },
  { id:'A002', action_type:'draft_approved', actor:'Admissions Lead', actor_type:'STAFF', case_id:'C002', patient:'Rolf Bauer', details:JSON.stringify({was_edited:true}), created_at:now, icon:'✅' },
  { id:'A003', action_type:'payment_detected', actor:'AI System', actor_type:'AI', case_id:'C004', patient:'Akira Tanaka', details:JSON.stringify({confidence:0.96}), created_at:now, icon:'💳' },
  { id:'A004', action_type:'consultation_scheduled', actor:'Admissions Lead', actor_type:'STAFF', case_id:'C006', patient:'Chen Wei', details:JSON.stringify({vaidya:'Dr. Ramesh K.', mode:'ZOOM'}), created_at:now, icon:'🩺' },
  { id:'A005', action_type:'taxi_requested', actor:'AI System', actor_type:'SYSTEM', case_id:'C009', patient:'Anke Petersen', details:JSON.stringify({flight:'LH1234'}), created_at:now, icon:'🚕' },
  { id:'A006', action_type:'sla_breach', actor:'System', actor_type:'SYSTEM', case_id:'C008', patient:'Carlos Mendoza', details:JSON.stringify({hours_elapsed:14}), created_at:now, icon:'⚠️' },
  { id:'A007', action_type:'discharge', actor:'Medical Team', actor_type:'STAFF', case_id:'C011', patient:'Keiko Yamamoto', details:JSON.stringify({stay_days:21}), created_at:now, icon:'🏥' },
  { id:'A008', action_type:'followup_sent', actor:'System', actor_type:'SYSTEM', case_id:'C011', patient:'Keiko Yamamoto', details:JSON.stringify({type:'WELFARE_CHECK'}), created_at:now, icon:'📬' },
];

const STAFF = [
  { id:'S001', name:'Dr. Ramesh K.', email:'ramesh@vaidyagrama.com', phone:'+91 99999 11111', role:'Medical Director', department:'medical', is_active:true },
  { id:'S002', name:'Dr. Suresh M.', email:'suresh@vaidyagrama.com', phone:'+91 99999 22222', role:'Medical Officer', department:'medical', is_active:true },
  { id:'S003', name:'Priya Nair', email:'priya@vaidyagrama.com', phone:'+91 99999 33333', role:'Admissions Lead', department:'admissions', is_active:true },
  { id:'S004', name:'Lakshmi R.', email:'lakshmi@vaidyagrama.com', phone:'+91 99999 44444', role:'Patient Relations', department:'admissions', is_active:true },
  { id:'S005', name:'Rajan P.', email:'rajan@vaidyagrama.com', phone:'+91 99999 55555', role:'Accounts Manager', department:'accounts', is_active:true },
  { id:'S006', name:'Sita K.', email:'sita@vaidyagrama.com', phone:'+91 99999 66666', role:'Reception Lead', department:'reception', is_active:true },
];

const NOTIFICATIONS = [
  { id:'N001', recipient_role:'admissions', notification_type:'sla_breach', title:'⚠️ SLA Breach: Carlos Mendoza', body:'No response sent within 12 hours.', case_id:'C008', is_read:false, sent_at:now },
  { id:'N002', recipient_role:'accounts', notification_type:'payment_detected', title:'💳 Payment detected: Akira Tanaka', body:'₹45,000 wire transfer. UTR892341700891.', case_id:'C004', is_read:false, sent_at:now },
  { id:'N003', recipient_role:'reception', notification_type:'upcoming_arrival', title:'🏥 Arrival tomorrow: Anke Petersen', body:'Flight LH1234 → AI 9876, 14:30 IST. Taxi booked.', case_id:'C009', is_read:false, sent_at:now },
  { id:'N004', recipient_role:'medical', notification_type:'consultation_scheduled', title:'🩺 Consultation: Chen Wei', body:'Zoom call with Dr. Ramesh K. on Mar 15, 10:00 AM.', case_id:'C006', is_read:true, sent_at:now },
  { id:'N005', recipient_role:'admissions', notification_type:'followup_due', title:'📬 Follow-up due: Keiko Yamamoto', body:'Welfare check email due — discharged 7+ days ago.', case_id:'C011', is_read:false, sent_at:now },
];

const TEMPLATES = [
  { id:'TPL001', name:'Initial Inquiry Response', category:'inquiry', subject:'Welcome to Vaidyagrama', body:'Dear {{patient_name}},\n\nThank you for reaching out...', variables:['patient_name','health_condition'], is_active:true },
  { id:'TPL002', name:'Post-Booking Info Email', category:'booking', subject:'Your Upcoming Stay at Vaidyagrama', body:'Dear {{patient_name}},\n\nWe are delighted to confirm your booking...', variables:['patient_name','arrival_date','stay_duration'], is_active:true },
  { id:'TPL003', name:'Post-Discharge Welfare Check', category:'followup', subject:'How Are You Feeling?', body:'Dear {{patient_name}},\n\nWe hope you are continuing to feel the benefits...', variables:['patient_name','discharge_date'], is_active:true },
  { id:'TPL004', name:'Annual Treatment Reminder', category:'followup', subject:'Time for Your Annual Renewal?', body:'Dear {{patient_name}},\n\nIt has been a year since your last stay...', variables:['patient_name','last_visit_date'], is_active:true },
  { id:'TPL005', name:'Rate & Advance Info (Internal)', category:'internal', subject:'Rate and Advance Information — {{patient_name}}', body:'Patient: {{patient_name}}\nRoom: {{room_number}}\nRate: ₹{{rate_per_day}}/day...', variables:['patient_name','room_number','rate_per_day','advance_amount'], is_active:true },
];

const AUTOMATIONS = [
  { id:'AUT001', name:'SLA Breach Alert', trigger_event:'case_no_response_12h', conditions:{}, actions:{ notify:'admissions', mark_sla:true }, is_active:true, run_count:3, last_run_at:now },
  { id:'AUT002', name:'Post-Discharge Welfare Email', trigger_event:'case_discharged_7d', conditions:{}, actions:{ send_template:'TPL003', create_followup:'WELFARE_CHECK' }, is_active:true, run_count:1, last_run_at:now },
  { id:'AUT003', name:'Arrival Day Notification', trigger_event:'arrival_tomorrow', conditions:{}, actions:{ notify:['reception','medical','admissions'] }, is_active:true, run_count:5, last_run_at:now },
  { id:'AUT004', name:'Payment Detection Alert', trigger_event:'payment_detected', conditions:{ confidence_above:0.5 }, actions:{ notify:['accounts','admissions'] }, is_active:true, run_count:8, last_run_at:now },
  { id:'AUT005', name:'Annual Treatment Reminder', trigger_event:'discharge_anniversary', conditions:{}, actions:{ send_template:'TPL004' }, is_active:true, run_count:0, last_run_at:null },
];

const INTEGRATIONS = [
  { id:'INT001', service_name:'Gmail', config:{ email:'healing@punarnava.org', status:'connected' }, is_active:true, last_tested_at:now, test_result:'OK' },
  { id:'INT002', service_name:'WhatsApp Business', config:{ phone:'+91 95855 27525', status:'connected' }, is_active:true, last_tested_at:now, test_result:'OK' },
  { id:'INT003', service_name:'Checkfront', config:{ host:'vaidyagrama.checkfront.com', status:'connected' }, is_active:true, last_tested_at:now, test_result:'OK' },
  { id:'INT004', service_name:'OpenAI (GPT-4o)', config:{ model:'gpt-4o', status:'connected' }, is_active:true, last_tested_at:now, test_result:'OK' },
  { id:'INT005', service_name:'Exotel (Phone)', config:{ toll_free:'1800 123 2230', status:'not_configured' }, is_active:false, last_tested_at:null, test_result:null },
  { id:'INT006', service_name:'PayPal', config:{ status:'not_configured' }, is_active:false, last_tested_at:null, test_result:null },
];

const SETTINGS = [
  { key:'sla_response_hours', value:'12', description:'Max hours for first response before SLA breach' },
  { key:'auto_followup_days', value:'7', description:'Days after discharge to send welfare check' },
  { key:'annual_reminder_enabled', value:'true', description:'Send annual treatment reminders' },
  { key:'default_currency', value:'"INR"', description:'Default currency for payments' },
  { key:'taxi_reminder_hours', value:'3', description:'Hours before arrival for taxi confirmation reminder' },
];

const INSIGHTS = {
  conditions: [{ health_condition:'Back/Joint Pain', count:31 },{ health_condition:'Stress/Burnout', count:24 },{ health_condition:'Diabetes Mgmt.', count:18 },{ health_condition:'Psoriasis/Skin', count:14 },{ health_condition:'Weight Mgmt.', count:13 }],
  countries: [{ country:'United Kingdom', count:22 },{ country:'Germany', count:18 },{ country:'United States', count:17 },{ country:'UAE', count:14 },{ country:'Singapore', count:11 }],
  conversion_stages: [{ status:'new_inquiry', count:58 },{ status:'qualified_inquiry', count:34 },{ status:'awaiting_payment', count:19 },{ status:'payment_received', count:11 },{ status:'booking_confirmed', count:8 }],
  average_stay_days: 18.4,
  referral_sources: [{ referral_source:'WEBSITE', count:28 },{ referral_source:'GOOGLE', count:22 },{ referral_source:'OLD_PATIENT', count:18 },{ referral_source:'VAIDYA_REFERRAL', count:14 },{ referral_source:'SOCIAL_MEDIA', count:10 },{ referral_source:'TRAVEL_OPERATOR', count:6 },{ referral_source:'WALK_IN', count:2 }],
  sla_breaches: 3,
  avg_response_hours: '4.2',
};

module.exports = { CASES, DRAFTS, PAYMENTS, TAXI, CONSULTATIONS, OCCUPANCY, OCCUPANCY_REPORT, FOLLOWUPS, AUDIT, STAFF, NOTIFICATIONS, TEMPLATES, AUTOMATIONS, INTEGRATIONS, SETTINGS, INSIGHTS };
