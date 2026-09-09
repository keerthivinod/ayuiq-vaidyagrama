/**
 * AyuIQ — Brand Identity & Product Constants
 * "Intelligent Patient Admissions, Powered by AI"
 *
 * This file is the single source of truth for all product identity.
 * When white-labelling for a client, only this file changes.
 */

const BRAND = {
  name: 'AyuIQ',
  tagline: 'Intelligent Patient Admissions, Powered by AI',
  version: '1.0.0',
  description: 'Enterprise AI Agent for Hospital Patient Booking & Admissions',

  // Support contacts (AyuIQ company — not the hospital)
  support_email: 'support@ayuiq.ai',
  website: 'https://ayuiq.ai',
  docs_url: 'https://docs.ayuiq.ai',

  // Used in email footers, error messages, API responses
  copyright: `© ${new Date().getFullYear()} AyuIQ. All rights reserved.`,

  // API versioning
  api_version: 'v1',
  api_prefix: '/api/v1',
};

/**
 * Hospital (Tenant) identity — loaded per-client from config.
 * This is what gets customised per hospital deployment.
 */
const DEFAULT_HOSPITAL = {
  name: process.env.HOSPITAL_NAME || 'Your Hospital',
  tagline: process.env.HOSPITAL_TAGLINE || '',
  email_from_name: process.env.EMAIL_FROM_NAME || 'Admissions Team',
  email_from: process.env.EMAIL_FROM || 'admissions@yourhospital.com',
  phone_primary: process.env.HOSPITAL_PHONE_PRIMARY || '',
  phone_tollfree: process.env.HOSPITAL_PHONE_TOLLFREE || '',
  website: process.env.HOSPITAL_WEBSITE || '',
  address: process.env.HOSPITAL_ADDRESS || '',
  timezone: process.env.HOSPITAL_TIMEZONE || 'Asia/Kolkata',
  currency: process.env.DEFAULT_CURRENCY || 'INR',
  country: process.env.HOSPITAL_COUNTRY || 'India',
};

/**
 * Agent identity — the persona of the AI in patient communications
 */
const AGENT_IDENTITY = {
  name: process.env.AGENT_NAME || `${DEFAULT_HOSPITAL.name} Admissions Assistant`,
  role: 'Admissions & Patient Care Intelligence Assistant',
  sign_off: process.env.AGENT_SIGNOFF || `${DEFAULT_HOSPITAL.email_from_name}\n${DEFAULT_HOSPITAL.phone_primary ? `📞 ${DEFAULT_HOSPITAL.phone_primary}` : ''}${DEFAULT_HOSPITAL.phone_tollfree ? ` | Toll-free: ${DEFAULT_HOSPITAL.phone_tollfree}` : ''}\n${DEFAULT_HOSPITAL.website ? `🌐 ${DEFAULT_HOSPITAL.website}` : ''}`,
};

module.exports = { BRAND, DEFAULT_HOSPITAL, AGENT_IDENTITY };
