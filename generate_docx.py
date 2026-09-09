from docx import Document
from docx.shared import Inches, Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE

# Create a new Document
doc = Document()

# Title
title = doc.add_heading("Vaidyagrama Hospital ERP System Requirements Document", 0)
title.alignment = WD_ALIGN_PARAGRAPH.CENTER

# Introduction
doc.add_paragraph(
    "This document outlines the current features and facilities of the Vaidyagrama Admissions Intelligence Agent software, combined with the new requirements for the PRO team in the hospital."
)

# Section 1: Current Software Features
doc.add_heading("1. Current Software Features and Facilities", level=1)

doc.add_heading("1.1 System Overview", level=2)
doc.add_paragraph(
    "The Vaidyagrama Admissions Intelligence Agent (AyuIQ) is an enterprise AI-powered patient admissions system designed for Ayurvedic hospitals, managing the entire patient journey from inquiry to post-discharge follow-up."
)

doc.add_heading("1.2 Key Capabilities", level=2)
capabilities = [
    "Multi-Channel Ingestion: Receive inquiries from WhatsApp, Email, Instagram, SMS, Voice calls, and Website forms",
    "AI-Powered Response Drafting: Generate warm, personalized draft responses for human staff approval",
    "Checkfront Integration: Real-time room availability checking and booking creation",
    "Intelligent Prioritization: Auto-classify cases by persona and priority",
    "End-to-End Journey Tracking: Complete patient journey from inquiry to discharge",
    "Payment Tracking: Monitor and verify advance payments",
    "Operational Tools: Taxi coordination, consultations, occupancy tracking",
]
for cap in capabilities:
    doc.add_paragraph(cap, style="List Bullet")

doc.add_heading("1.3 Technology Stack", level=2)
tech_stack = [
    "Backend: Node.js with Express",
    "Database: PostgreSQL with connection pooling",
    "AI: OpenAI GPT-4o / Anthropic Claude (configurable)",
    "Booking Engine: Checkfront API integration",
    "Communication Channels: WhatsApp Business API, Twilio (SMS/Voice), Instagram Messaging",
    "Payment Gateways: PayPal, Razorpay, Stripe",
    "Automation: n8n workflow integration",
]
for tech in tech_stack:
    doc.add_paragraph(tech, style="List Bullet")

doc.add_heading("1.4 Multi-Channel Communication", level=2)
channels = [
    "WhatsApp: Inbound and outbound messaging",
    "Email: Inbound via IMAP, outbound via SMTP/Gmail",
    "Instagram DM: Direct messaging",
    "SMS: Via Twilio or Exotel",
    "Voice Calls: Call handling",
    "Website Forms: Enquiry form submissions",
]
for channel in channels:
    doc.add_paragraph(channel, style="List Bullet")

doc.add_heading("1.5 Patient Journey Stages", level=2)
stages = [
    "inquiry: Initial patient inquiry",
    "admission_evaluation: Patient qualified for admission",
    "consultation_scheduled: Doctor consultation booked",
    "consultation_completed: Consultation finished",
    "booking: Booking confirmed with Checkfront",
    "travel_preparation: Patient sharing travel info",
    "airport_pickup: Taxi arranged for pickup",
    "arrival: Patient arrived at facility",
    "orientation: Orientation pending",
    "treatment_stay: Active treatment in progress",
    "discharge: Patient discharged",
    "post_discharge_followup: 7-day welfare check",
]
for stage in stages:
    doc.add_paragraph(stage, style="List Bullet")

doc.add_heading("1.6 Payment Processing", level=2)
payments = [
    "PayPal: For international patients",
    "Razorpay: For Indian patients",
    "Stripe: International alternative",
    "Payment states: DETECTED → VERIFIED → FAILED",
]
for payment in payments:
    doc.add_paragraph(payment, style="List Bullet")

doc.add_heading("1.7 Operations Management", level=2)
operations = [
    "Taxi Coordination: Store pickup details, assign drivers, track status",
    "Consultations: Schedule online/onsite, track fees, store notes",
    "Occupancy Tracking: Record daily room occupancy, generate revenue reports",
    "Follow-ups: Post-discharge checks, annual reminders, medicine requests",
]
for op in operations:
    doc.add_paragraph(op, style="List Bullet")

# Section 2: New Requirements
doc.add_heading("2. New Requirements for ERP Enhancement", level=1)

doc.add_heading("2.1 Booking Enquiries", level=2)
enquiries = [
    "Website: Direct website inquiries",
    "Phone calls: To PR, Vaidyas, Tollfree, Vaidyagrama",
    "Emails: Patient email communications",
    "Whatsapp messages: WhatsApp inquiries",
    "Social Media: Facebook, Instagram, etc.",
    "Agents/Group Leaders: Referrals from agents",
    "OP (Outpatient): Existing outpatient referrals",
    "Old patients of VG: Previous patient inquiries",
]
for enquiry in enquiries:
    doc.add_paragraph(enquiry, style="List Bullet")

doc.add_heading("2.2 Room Options", level=2)
rooms = [
    "Cluster 1, 2, 3: 36 rooms (Room 101-112, 201-212, 301-312)",
    "Cluster 4: 12 rooms (Room 401-412)",
    "Cluster 5: 12 rooms (Room 501-512)",
    "Cluster 6: 12 rooms (Room 601-612)",
    "Ekanta: 4 apartments with 8 rooms (4 Master bedrooms & 4 Guest bedrooms)",
    "Nivrittigrama: NG1 to NG19 homes",
    "Special Nivrittigrama: NG10, NG16, NG4",
    "Acharya Nivas: 2 room house",
    "Balagrama: 15 simple rooms (BG401 to BG415)",
    "Physician Block rooms: PB2A, PB2B, PB4, PB5",
]
for room in rooms:
    doc.add_paragraph(room, style="List Bullet")

doc.add_heading("2.3 Room Booking Preferences", level=2)
preferences = [
    "Front Facing Rooms: 101, 104, 105, 108, 109, 112; 201, 204, 205, 208, 209, 212; 301, 304, 305, 308, 309, 312",
    "Back Facing Rooms: 102, 103, 106, 107, 110, 111; 202, 203, 206, 207, 210, 211; 302, 303, 306, 307, 310, 311",
    "Options to choose and hold rooms",
    "Special rooms: Mark as category",
    "3 Levels of Rooms: Normal room, VIP room, VVIP room",
    "Patient room preference: Field to add info",
    "Patient room arrangement preferences: Field to add info",
    "Patient Box Storage info: Field to add info",
]
for pref in preferences:
    doc.add_paragraph(pref, style="List Bullet")

doc.add_heading("2.4 Rate Masters", level=2)
rates = [
    "Rooms: Different room rates",
    "Treatments: Treatment package rates",
    "Laundry: Laundry service charges",
    "Wi-Fi: Internet service charges",
    "Taxi: Transportation charges",
    "Lab tests: Diagnostic test charges",
    "Incidental expenses: Purchases and other expenses",
]
for rate in rates:
    doc.add_paragraph(rate, style="List Bullet")

doc.add_heading("2.5 Online Consultation Booking", level=2)
consultations = [
    "Calendly-like options for booking specific doctors",
    "Sessions & Vaidyas: Schedule sessions with specific practitioners",
]
for cons in consultations:
    doc.add_paragraph(cons, style="List Bullet")

doc.add_heading("2.6 Zoom Consultation Fees", level=2)
doc.add_paragraph("Indian patients:")
indian_fees = [
    "Zoom With Medical Directors: Rs 1000",
    "Zoom With Medical Officers: Rs 500",
]
for fee in indian_fees:
    doc.add_paragraph(fee, style="List Bullet 2")

doc.add_paragraph("International patients:")
intl_fees = [
    "Zoom With Medical Directors: USD 95 (Including one month medicines – Courier charges extra)",
    "Zoom With Medical Officers: USD 60",
]
for fee in intl_fees:
    doc.add_paragraph(fee, style="List Bullet 2")

doc.add_paragraph(
    "Note: The Consultation Fees can be later considered as part of Advance payment for patients coming for admission to VG."
)

doc.add_heading("2.7 Temporary Booking Criteria", level=2)
temp_booking = [
    "Up to 5 days: No temporary booking needed – Straight booking can be done",
    "Advance payment: Mandatory before any usual booking",
    "Walk-in bookings: Give options for taking bookings 2-3-6 hours before patient arrival",
]
for tb in temp_booking:
    doc.add_paragraph(tb, style="List Bullet")

doc.add_heading("2.8 Initial Form", level=2)
initial_form = [
    "Name, Address, Country, Phone number, Email ID",
    "From date, To date of admission",
    "Referred by: ABC…",
    "Rate: Can be mentioned as INR (USD) and USD (INR) for respective patients",
]
for field in initial_form:
    doc.add_paragraph(field, style="List Bullet")

doc.add_heading("2.9 Pre-arrival Form", level=2)
pre_form = [
    "Basic info from Initial Form",
    "Any Other Name: Field to add",
    "Travel info: Field to share",
    "Advance payment info: Field to share",
    "For foreigners: Passport & visa fields",
    "For Indians: Aadhar card & Insurance info fields",
]
for field in pre_form:
    doc.add_paragraph(field, style="List Bullet")

doc.add_heading("2.10 C-Form", level=2)
c_form = [
    "Shared with non-Indian patients by email through ERP before arrival",
    "All basic details auto-populated from initial forms",
    "Printed out for signature on arrival, if not filled before arrival",
]
for cf in c_form:
    doc.add_paragraph(cf, style="List Bullet")

doc.add_heading("2.11 Check-In Form", level=2)
checkin_form = [
    "Provision to attach guest photo taken on arrival",
    "All available info populated already in the form",
    "Printed out for signature on arrival",
]
for cif in checkin_form:
    doc.add_paragraph(cif, style="List Bullet")

doc.add_heading("2.12 Taxi Booking Module", level=2)
taxi_module = [
    "Trigger note when Pre-arrival form has travel info",
    "Taxi info and driver info in available field",
    "Sent to patient also by email/message",
]
for tm in taxi_module:
    doc.add_paragraph(tm, style="List Bullet")

doc.add_heading("2.13 Payment Options for Consultation Fees & Booking Advance", level=2)
payment_options = ["UPI", "Netbanking", "Paypal", "Card", "Wise"]
for po in payment_options:
    doc.add_paragraph(po, style="List Bullet")

doc.add_heading("2.14 Agent/Group Leader Master File", level=2)
agents = [
    "Sample Group Leader 1",
    "Sample Group Leader 2",
    "Sample Referral Partner 1",
    "Sample Referral Partner 2",
    "Sample Referral Partner 3",
    "Sample Group Leader 3",
    "Sample Referral Partner 4",
    "Sample Referral Partner 5",
    "Sample Referral Partner 6",
    "Sample Referral Partner 7",
    "Sample Referral Partner 8",
    "Sample Referral Partner 9",
    "Sample Referral Partner 10",
    "Sample Referral Partner 11",
    "Sample Travel Agent 1",
    "Sample Referral Partner 12",
    "Sample Referral Partner 13",
    "Sample Travel Agent 2",
    "Sample Travel Agent 3",
    "Sample Referral Partner 14",
    "Sample Referral Partner 15",
    "Sample Referral Partner 16",
    "Sample Referral Partner 17",
    "Sample Referral Partner 18",
    "Sample Referral Partner 19",
    "Sample Referral Partner 20",
    "Sample Referral Partner 21",
    "Sample Referral Partner 22",
    "Sample Referral Partner 23",
    "Sample Referral Partner 24",
]
for agent in agents:
    doc.add_paragraph(agent, style="List Bullet")

doc.add_heading("2.15 Reports to be Generated by ERP", level=2)
reports = [
    "Occupancy Income Chart",
    "Tracker sheet – for Patient Conversion info",
    "Online Consultations",
    "OP patients",
    "IP Patients",
    "Country-wise IP patients",
    "Vaidya-wise IP patients",
    "Age-wise IP patients",
    "Gender-wise IP patients",
    "Disease-wise IP patients",
    "VIP Patients",
    "Repeat patients",
    "Month-wise/Yearly patient info",
    "Cluster-wise patient info",
]
for report in reports:
    doc.add_paragraph(report, style="List Bullet")

doc.add_heading("2.16 Scope of ERP", level=2)
scope = [
    "Language of choice option for patients to fill forms etc.",
    "Emails through ERP",
    "Whatsapp messages through ERP",
    "Social Media Chatbot through ERP",
    "Master files accessible for amendment to Admin in VG counterpart",
    "Connected to the official email ID",
    "Report the daily number of mails",
    "Report the daily number of replies",
    "Set 1, 2, 3 reminder mails at intervals of 3 days each, for mails not getting guest response",
    "Set phone call reminder if 3 reminders do not get response",
    "Last year patients – Reminder mail from PR to go before 6 months",
    "Discharged patients – Mail from vaidyas 6 weeks after discharge",
    "Tracker sheet report – weekly",
    "Fields needed for all Master files",
    "Fields needed to add/edit master files",
    "Shoot messages/popups to all concerned about 1. Next day admission 2. Zoom call reminder",
    "Reports should be transferred to Excel & emailed anytime",
]
for s in scope:
    doc.add_paragraph(s, style="List Bullet")

# Conclusion
doc.add_heading("Conclusion", level=1)
doc.add_paragraph(
    "This comprehensive document combines the existing capabilities of the Vaidyagrama Admissions Intelligence Agent with the new requirements specified. It serves as a complete guide for the PRO team to understand what features and functionalities should be implemented in the hospital's ERP system."
)

# Save the document
doc.save("Vaidyagrama_ERP_Requirements.docx")
print("Word document created successfully: Vaidyagrama_ERP_Requirements.docx")
