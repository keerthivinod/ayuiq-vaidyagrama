# Tenant Isolation — Status and Enablement Runbook

**Current state: NOT enforced. Safe for one hospital. A blocker for the second.**

## The gap

AyuIQ is sold as a multi-hospital platform. It has a `tenants` table, a
`super_admin` role, `tenant_id` in every JWT, and a `tenantScope` middleware.
None of that was connected to the data:

| Expected | Actual (before migration 013) |
|---|---|
| `tenantScope` applied to routes | Written, used by **zero** routes |
| Room-management tables carry `tenant_id` | **No `tenant_id` column at all** |
| Queries filter by tenant | **14 of 18** route modules never mention it |
| Database enforces isolation | No row-level security anywhere |

With one hospital in production this is latent — every row belongs to
Vaidyagrama, so an unfiltered query returns only Vaidyagrama's data. **The
moment a second hospital is onboarded, every unfiltered query becomes a
cross-tenant patient data breach.**

This is a business-model-level defect, not a bug. Do not onboard a second
hospital until the steps below are complete.

## What migration 013 already did

- Added `tenant_id` (defaulting to `'default'`) and an index to all 28
  room-management tables.
- Created a `ayuiq_current_tenant()` session helper.
- Created `tenant_isolation` row-level-security policies on all
  patient-data tables — **created but deliberately not enabled**.
- Added `v_tenant_isolation_status` to check readiness per table.

Nothing about application behaviour changed. Migration 013 is safe to apply
immediately and should be.

## Why the policies are not enabled

Turning on row-level security before the application sets a tenant context
on every connection makes every query match zero rows. The system would
appear to have lost all patient data, mid-clinic.

The policies deliberately treat an unset tenant as **no access** rather than
**all access**: a misconfigured connection must see nothing rather than
everything. That is the safe failure direction, and it is exactly why the
application change has to land first.

## Enablement sequence

### Step 1 — Apply migration 013

```bash
npm run migrate
psql "$DATABASE_URL" -c "SELECT * FROM v_tenant_isolation_status;"
```

Every row serving patient data should show `has_tenant_column = true` and
`has_policy = true`, with `rls_enabled = false`.

### Step 2 — Backfill the real tenant id

Existing rows carry the literal `'default'`. Create the hospital's tenant
record, then relabel. Run inside a transaction and check the counts before
committing — the backfill queries are listed at the end of
`migrations/013_tenant_isolation.sql`.

### Step 3 — Set the tenant context on every connection

This is the application change, and it is the real work. Every checked-out
connection must declare which tenant it is acting for:

```js
// Wrap pool checkout so no query can run without a tenant context.
async function withTenant(pool, tenantId, fn) {
  const client = await pool.connect();
  try {
    // `true` scopes the setting to the transaction, so it cannot leak to
    // the next request that reuses this pooled connection — which is the
    // failure mode that would silently cross tenants.
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['ayuiq.tenant_id', tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
```

Then apply `tenantScope` globally so `req.tenant_id` is always populated,
and route every query through the wrapper.

**Watch for:** background jobs. The scheduler (`startScheduledTasks`), the
nightly learning cycle, and the channel webhooks all run without a request
context and currently hardcode `'default'`. Each needs to iterate tenants
explicitly rather than assuming one.

### Step 4 — Verify on a staging copy

Restore a production snapshot, complete steps 1–3, and confirm normal
queries still return data. Then create a second test tenant, seed it, and
confirm each tenant's queries return only their own rows.

### Step 5 — Enable enforcement

Write `migrations/015_enable_rls.sql`:

```sql
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE cases    ENABLE ROW LEVEL SECURITY;
-- ...one line per table in v_tenant_isolation_status
```

Reversible in seconds with `DISABLE ROW LEVEL SECURITY` if anything is
wrong, which is why the policies were created separately from the switch.

### Step 6 — Prove it

Add an integration test that creates two tenants, writes a patient to each,
and asserts that a query scoped to tenant A returns zero of tenant B's rows.
Until that test exists and passes, isolation is an intention rather than a
guarantee.

## Note on the migration owner

Row-level security does not apply to the table owner or to superusers
unless `FORCE ROW LEVEL SECURITY` is set. Confirm the application connects
as a role that is **not** the table owner, or add:

```sql
ALTER TABLE patients FORCE ROW LEVEL SECURITY;
```

Otherwise the policies are installed, enabled, and bypassed — the most
misleading of the possible outcomes, because everything looks correct.
