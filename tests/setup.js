// Runs before every test file.
//
// AYUIQ_SKIP_DOTENV stops config/index.js from loading the developer's
// local .env. Without it the suite inherited real credentials — a test
// asserting "no provider configured" actually reached the live API — and
// tests that simulate NODE_ENV=production picked up real secrets, hiding
// the very validation failures they were checking for.
process.env.AYUIQ_SKIP_DOTENV = '1';
process.env.NODE_ENV = 'test';
