/**
 * Migration static analysis.
 *
 * The migration runner applies migrations/*.sql in filename order against
 * the live database. A migration that references a table created by a
 * later file fails halfway through, leaving the schema partially applied.
 * That is exactly what happened when the room-management integrity
 * migration was numbered 009 while the tables it constrained were created
 * in 012.
 *
 * These checks run without a database, so CI catches ordering and safety
 * regressions before anything touches a real one.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

const files = fs.readdirSync(MIGRATIONS_DIR)
  .filter(f => f.endsWith('.sql'))
  .sort();

function read(file) {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
}

// Strip comments and string literals so keyword scanning does not match
// prose inside a RAISE NOTICE or a comment block.
function stripNoise(sql) {
  return sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:[^']|'')*'/g, "''");
}

function tablesCreatedIn(sql) {
  const clean = stripNoise(sql);
  const names = new Set();
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
  let m;
  while ((m = re.exec(clean))) names.add(m[1].toLowerCase());
  return names;
}

function tablesReferencedIn(sql) {
  const clean = stripNoise(sql);
  const names = new Set();
  const patterns = [
    /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi,
    /\bINSERT\s+INTO\s+([a-z_][a-z0-9_]*)/gi,
    /\bREFERENCES\s+([a-z_][a-z0-9_]*)/gi,
    // CREATE INDEX ... ON t (...) — but not "ON CONFLICT (col)".
    /\bON\s+(?!conflict\b)([a-z_][a-z0-9_]*)\s*\(/gi,
    /\bFROM\s+([a-z_][a-z0-9_]*)/gi,
    /\bJOIN\s+([a-z_][a-z0-9_]*)/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(clean))) names.add(m[1].toLowerCase());
  }
  return names;
}

// PostgreSQL catalogue and pseudo-tables, plus SQL keywords the coarse
// FROM/JOIN patterns can pick up.
const NOT_USER_TABLES = new Set([
  'pg_constraint', 'pg_indexes', 'pg_type', 'pg_extension', 'pg_class',
  'pg_available_extensions', 'pg_attribute', 'pg_namespace', 'pg_proc',
  'information_schema', 'gist', 'btree', 'values', 'select', 'unnest',
  'generate_series', 'now', 'dual', 'each', 'jsonb_array_elements',
]);

describe('migration files', () => {
  test('there is at least one migration', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test('every migration is numerically prefixed and uniquely ordered', () => {
    const prefixes = files.map(f => f.split('_')[0]);

    for (const p of prefixes) {
      expect(p).toMatch(/^\d{3}$/);
    }
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  test('no migration drops a type, table, or column', () => {
    // schema_room_management.sql opened with ten `DROP TYPE ... CASCADE`
    // statements. Dropping an enum with CASCADE removes every column
    // using it — bookings.status among them — and everything depending on
    // those columns. A migration must never destroy data implicitly.
    for (const file of files) {
      const clean = stripNoise(read(file));
      const destructive = clean.match(/\bDROP\s+(TYPE|TABLE|COLUMN|SCHEMA|DATABASE)\b/gi) || [];

      expect({ file, destructive }).toEqual({ file, destructive: [] });
    }
  });

  test('tables are created before any migration references them', () => {
    const created = new Set();
    const problems = [];

    for (const file of files) {
      const sql = read(file);
      const referenced = tablesReferencedIn(sql);
      const createdHere = tablesCreatedIn(sql);

      for (const table of referenced) {
        if (NOT_USER_TABLES.has(table)) continue;
        if (table.startsWith('pg_') || table.startsWith('v_')) continue;
        if (created.has(table) || createdHere.has(table)) continue;
        problems.push(`${file} references "${table}" before it is created`);
      }

      for (const t of createdHere) created.add(t);
    }

    expect(problems).toEqual([]);
  });

  test('a table is not defined with two different shapes', () => {
    // migrations/001 and the room-management baseline both defined
    // `consultations` with completely different columns. Because 001 ran
    // first, the second CREATE TABLE IF NOT EXISTS silently did nothing
    // and POST /roomsys/consultations inserted columns that did not
    // exist. Renamed to rms_consultations.
    const seen = new Map();
    const duplicates = [];

    for (const file of files) {
      for (const table of tablesCreatedIn(read(file))) {
        if (seen.has(table)) {
          duplicates.push(`"${table}" created in both ${seen.get(table)} and ${file}`);
        } else {
          seen.set(table, file);
        }
      }
    }

    expect(duplicates).toEqual([]);
  });

  test('dollar-quoted blocks are balanced', () => {
    // An unbalanced $$ makes the whole file unparseable, and the runner
    // executes each file as a single statement — so one typo aborts the
    // entire migration.
    for (const file of files) {
      const count = (read(file).match(/\$\$/g) || []).length;
      expect({ file, balanced: count % 2 === 0 }).toEqual({ file, balanced: true });
    }
  });

  test('seed inserts cannot duplicate on re-run', () => {
    // The runner has no applied-migration ledger, so every file re-runs on
    // each `npm run migrate`. An unguarded INSERT therefore duplicates
    // reference data every time.
    const unguarded = [];

    for (const file of files) {
      const clean = stripNoise(read(file));
      const statements = clean.split(';');

      for (const stmt of statements) {
        if (!/\bINSERT\s+INTO\b/i.test(stmt)) continue;
        const guarded = /ON\s+CONFLICT/i.test(stmt)
          || /IF\s+NOT\s+EXISTS/i.test(stmt)
          || /WHERE\s+NOT\s+EXISTS/i.test(stmt);
        if (!guarded) {
          unguarded.push(`${file}: ${stmt.trim().slice(0, 70).replace(/\s+/g, ' ')}`);
        }
      }
    }

    expect(unguarded).toEqual([]);
  });
});

describe('room management integrity migration', () => {
  const integrity = files.find(f => f.includes('room_management_integrity'));

  test('exists', () => {
    expect(integrity).toBeDefined();
  });

  test('installs the no-double-booking exclusion constraint', () => {
    // The application-level lock is not sufficient on its own: two
    // transactions can both pass a SELECT before either INSERTs. This
    // constraint is what actually makes double-booking impossible.
    const sql = read(integrity);

    expect(sql).toMatch(/EXCLUDE\s+USING\s+gist/i);
    expect(sql).toMatch(/daterange\(check_in_date,\s*check_out_date,\s*'\[\)'\)/);
    expect(sql).toMatch(/btree_gist/);
  });

  test('the exclusion window is half-open so checkout day can be rebooked', () => {
    // '[)' means one guest checking out on the 5th and the next checking
    // in on the 5th is not an overlap. '[]' would block same-day turnover
    // across the whole property.
    expect(read(integrity)).toMatch(/'\[\)'/);
    expect(read(integrity)).not.toMatch(/daterange\([^)]*'\[\]'\)/);
  });

  test('only inventory-holding statuses are constrained', () => {
    const sql = read(integrity);
    const clause = sql.match(/WHERE\s*\(status IN \(([^)]*)\)\)/i);

    expect(clause).not.toBeNull();
    expect(clause[1]).toMatch(/provisional/);
    expect(clause[1]).toMatch(/confirmed/);
    expect(clause[1]).toMatch(/checked_in/);
    expect(clause[1]).not.toMatch(/cancelled/);
  });
});
