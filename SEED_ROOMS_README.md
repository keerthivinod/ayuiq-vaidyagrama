## Vaidyagrama Room Management - Demo Seed Script

Quickly seed the database with multi-stage demo data to showcase the software to clients.

### Quick Start (via API)
```
# Seed all stages (1, 2, and 3)
curl -X POST "http://localhost:4817/api/v1/roomsys/seed"

# Or specify stage:
curl -X POST "http://localhost:4817/api/v1/roomsys/seed?stage=1"
curl -X POST "http://localhost:4817/api/v1/roomsys/seed?stage=2"
curl -X POST "http://localhost:4817/api/v1/roomsys/seed?stage=3"

# Reset all data
curl -X POST "http://localhost:4817/api/v1/roomsys/seed?stage=reset"
```

### Stage Descriptions

#### Stage 1: Basic Setup
- 9 Properties (Clusters 1-6, Ekanta, Nivrittigrama, Balagrama)
- 8 Room Categories (Economy to VVIP)
- 8 Amenities (AC, WiFi, TV, etc.)
- No rooms or bookings yet
- **Use case:** "This is how you set up your property structure"

#### Stage 2: Active Operations  
- 64 Rooms (across all properties)
- 3 Guests (international patients)
- 3 Bookings (some confirmed, in various stages)
- **Use case:** "This is a typical day - guests have booked, rooms are allocated"

#### Stage 3: Full Operations
- 4 Doctors with schedules
- 4 Consultation types (Initial, Follow-up, Free chat)
- 5 Consultations (some completed, some scheduled)
- 3 Free session requests (pending)
- 3 Travel Agents
- 5 Booking Channels (Website, Phone, WhatsApp, etc.)
- Housekeeping status for rooms
- **Use case:** "Everything running - consultations, agents, housekeeping"

### Demo URLs

1. **Guest Booking (Public)**  
   `http://localhost:4817/book.html`
   
   Features:
   - Book a Stay (with room selection)
   - Book a Consultation (select doctor, date, time slot)
   - Request Free 15-min Chat

2. **Staff Admin (Internal)**  
   `http://localhost:4817/admin_rooms.html`
   
   Features:
   - Dashboard with stats
   - Room Management
   - Booking Management
   - Check-in/Check-out
   - Housekeeping
   - Consultations
   - Doctors
   - Agents
   - Reports

### Flow for Client Demo

**Start:** Show Stage 1 - "This is where you configure your properties"

**Then:** Seed Stage 2 - "Now guests are booking rooms"

**Finally:** Seed Stage 3 - "Full operations with consultations"

### Command Line (Alternative)

```bash
# Run the seed script directly
node scripts/seed_rooms.js

# Specific stage
node scripts/seed_rooms.js --stage 1
node scripts/seed_rooms.js --stage 2
node scripts/seed_rooms.js --stage 3

# Reset
node scripts/seed_rooms.js --reset
```

### Database Requirements

The seed script requires these tables (from schema_room_management.sql):
- properties
- room_categories  
- room_amenities
- rms_rooms
- guests
- bookings
- doctors
- consultation_types
- doctor_availability
- consultations
- free_sessions
- agents
- booking_channels
- room_housekeeping

Run the schema first:
```bash
psql $DATABASE_URL -f schema_room_management.sql
```