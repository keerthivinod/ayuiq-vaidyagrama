# Legacy schema files — DO NOT RUN

These two files predate the `migrations/` directory. They are kept only as
historical reference. **Neither is safe to execute against a database that
holds data.**

`migrations/` is now the single source of truth. Apply the schema with:

```bash
npm run migrate
```

## Why these files are unsafe

### `schema_room_management.sql`

It opens with ten `DROP TYPE ... CASCADE` statements:

```sql
DROP TYPE IF EXISTS booking_status CASCADE;
DROP TYPE IF EXISTS room_status CASCADE;
...
```

`DROP TYPE ... CASCADE` removes every column that uses the type, and
everything depending on those columns. Running this against a live database
drops `bookings.status`, `rms_rooms.status` and their dependent constraints,
indexes and views — silently, in one statement.

It also ends with unconditional `INSERT` statements, so every run duplicates
the reference data: room categories, properties, doctors, agents and
consultation types.

It was a one-shot bootstrap script shaped like a schema file.

### `schema.sql`

Superseded by `migrations/001_initial_schema.sql`, which defines the same
tables **plus `tenant_id` columns**. `schema.sql` has none, so a database
built from it cannot isolate one hospital's data from another's.

The two also disagreed on table shapes, and nothing recorded which of them a
given database had been built from.

## What replaced them

| Legacy file | Replacement |
|---|---|
| `schema.sql` | `migrations/001_initial_schema.sql` |
| `schema_room_management.sql` | `migrations/009_room_management_baseline.sql` |

`009` is the same room-management schema made safe to re-run: no `DROP`
statements, enums created only when absent, `CREATE TABLE IF NOT EXISTS`
throughout, and seed data guarded with `ON CONFLICT DO NOTHING` so edits
staff have made to reference data survive.

It also renames the room-management `consultations` table to
`rms_consultations`. Both files defined a table called `consultations` with
completely different columns; because `001` ran first, the second definition
silently did nothing and `POST /roomsys/consultations` inserted columns that
did not exist. The `rms_` prefix follows the convention already used for
`rms_rooms`, where the original author had hit the same clash.

## If you previously ran these by hand

Check for the damage the old files could have caused:

```sql
-- Overlapping bookings on the same room (should return no rows)
SELECT * FROM v_booking_conflicts;

-- Duplicated reference data from repeated seed runs
SELECT code, COUNT(*) FROM room_categories GROUP BY code HAVING COUNT(*) > 1;
SELECT code, COUNT(*) FROM properties      GROUP BY code HAVING COUNT(*) > 1;
SELECT email, COUNT(*) FROM doctors        GROUP BY email HAVING COUNT(*) > 1;
```
