/**
 * AyuIQ — Database Backup Script
 *
 * Runs pg_dump and optionally uploads the compressed backup to
 * a Google Cloud Storage bucket.
 *
 * Usage:
 *   node scripts/backup.js
 *   node scripts/backup.js --local-only   (skip GCS upload)
 *   node scripts/backup.js --dry-run      (validate config, no dump)
 *
 * Environment variables used:
 *   DATABASE_URL          — PostgreSQL connection string
 *   GCS_BACKUP_BUCKET     — GCS bucket name (optional)
 *   GCS_KEY_FILE          — Path to GCP service account JSON (optional)
 *   BACKUP_RETENTION_DAYS — Days to keep old backups (default: 30)
 */

require('dotenv').config();

const { execSync, spawnSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

// ─────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────

const DATABASE_URL      = process.env.DATABASE_URL;
const GCS_BUCKET        = process.env.GCS_BACKUP_BUCKET;
const GCS_KEY_FILE      = process.env.GCS_KEY_FILE;
const RETENTION_DAYS    = parseInt(process.env.BACKUP_RETENTION_DAYS || '30');
const BACKUP_DIR        = path.join(__dirname, '..', '.backups');
const DRY_RUN           = process.argv.includes('--dry-run');
const LOCAL_ONLY        = process.argv.includes('--local-only');

const ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const FILENAME = `ayuiq_backup_${ts}.sql.gz`;
const FILEPATH = path.join(BACKUP_DIR, FILENAME);

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function log(msg, data = '') {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(data ? `${line} — ${JSON.stringify(data)}` : line);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    log(`Created backup directory: ${dir}`);
  }
}

function validateConfig() {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL environment variable is required');
  }
  // Check pg_dump is available
  const check = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
  if (check.error) {
    throw new Error('pg_dump not found. Install PostgreSQL client tools.');
  }
  log('Config validated', { bucket: GCS_BUCKET || 'none (local only)', retention_days: RETENTION_DAYS });
}

// ─────────────────────────────────────────────────────────────
// STEP 1 — RUN pg_dump
// ─────────────────────────────────────────────────────────────

function runDump() {
  log(`Starting pg_dump → ${FILENAME}`);
  ensureDir(BACKUP_DIR);

  // pg_dump | gzip → .sql.gz
  // Using shell pipe; DATABASE_URL is from env, not user input — safe
  const cmd = `pg_dump "${DATABASE_URL}" --no-owner --no-acl --format=plain | gzip > "${FILEPATH}"`;

  const result = spawnSync('bash', ['-c', cmd], {
    stdio: 'inherit',
    env: { ...process.env },
  });

  if (result.status !== 0) {
    throw new Error(`pg_dump exited with code ${result.status}`);
  }

  const stats = fs.statSync(FILEPATH);
  log(`Dump complete`, { file: FILENAME, size_mb: (stats.size / 1024 / 1024).toFixed(2) });
  return FILEPATH;
}

// ─────────────────────────────────────────────────────────────
// STEP 2 — UPLOAD TO GCS
// ─────────────────────────────────────────────────────────────

async function uploadToGCS(filePath) {
  if (!GCS_BUCKET) {
    log('GCS_BACKUP_BUCKET not set — skipping upload');
    return;
  }

  log(`Uploading to gs://${GCS_BUCKET}/backups/${FILENAME}`);

  try {
    const { Storage } = require('@google-cloud/storage');
    const storageOpts = GCS_KEY_FILE ? { keyFilename: GCS_KEY_FILE } : {};
    const storage  = new Storage(storageOpts);
    const bucket   = storage.bucket(GCS_BUCKET);

    await bucket.upload(filePath, {
      destination: `backups/${FILENAME}`,
      metadata: {
        contentType: 'application/gzip',
        metadata: {
          created_by: 'ayuiq-backup-script',
          database:   DATABASE_URL.split('@').pop(), // host:port/db only, no credentials
        },
      },
    });

    log(`Upload complete: gs://${GCS_BUCKET}/backups/${FILENAME}`);
  } catch (err) {
    // @google-cloud/storage is optional — warn but don't fail the backup
    if (err.code === 'MODULE_NOT_FOUND') {
      log('WARN: @google-cloud/storage not installed — skipping GCS upload. Run: npm install @google-cloud/storage');
    } else {
      throw err;
    }
  }
}

// ─────────────────────────────────────────────────────────────
// STEP 3 — PRUNE OLD LOCAL BACKUPS
// ─────────────────────────────────────────────────────────────

function pruneOldBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return;

  const cutoff  = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const files   = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.sql.gz'));
  let   removed = 0;

  for (const file of files) {
    const fp    = path.join(BACKUP_DIR, file);
    const mtime = fs.statSync(fp).mtimeMs;
    if (mtime < cutoff) {
      fs.unlinkSync(fp);
      removed++;
    }
  }

  if (removed > 0) log(`Pruned ${removed} old backup(s) older than ${RETENTION_DAYS} days`);
}

// ─────────────────────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────────────────────

async function main() {
  log('AyuIQ Backup Script starting');

  validateConfig();

  if (DRY_RUN) {
    log('DRY RUN — no backup created');
    process.exit(0);
  }

  const filePath = runDump();

  if (!LOCAL_ONLY) {
    await uploadToGCS(filePath);
  }

  pruneOldBackups();

  log('Backup completed successfully', { file: FILENAME });
}

main().catch(err => {
  console.error(`[BACKUP ERROR] ${err.message}`);
  process.exit(1);
});
