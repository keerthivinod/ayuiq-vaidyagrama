-- Seed data for testing the Admissions Agent

-- Initial Staff Users
INSERT INTO staff_users (name, email, role) VALUES
('Admissions Lead', 'admissions@vaidyagrama.com', 'LEAD'),
('Support Staff', 'support@vaidyagrama.com', 'ASSISTANT');

-- Mock Patient
INSERT INTO patients (name, email, phone, country) VALUES
('John Doe', 'john.doe@example.com', '+1234567890', 'United Kingdom');

-- Mock Inquiry Message
-- Note: UUIDs should be generated or looked up in a real scenario
-- This is just for schema verification and manual testing illustration.
