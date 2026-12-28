# TEJAM database

The schema was applied to the Supabase project as five migrations. Apply them
in this order on a fresh project (Supabase dashboard > SQL editor, or
`supabase db push` if you use the CLI):

| # | Migration name              | What it does                                                        |
|---|-----------------------------|---------------------------------------------------------------------|
| 1 | `tejam_tables`              | Tables, constraints, indexes, `updated_at` triggers, RLS enabled, categories seed |
| 2 | `tejam_functions_triggers`  | `tj_is_admin()`, signup trigger, role/moderation guards, rating refresh, `tj_create_order`, `tj_update_order_status`, `tj_public_stats` |
| 3 | `tejam_rls_policies`        | Row Level Security policies and the `tejam` storage bucket policies |
| 4 | `tejam_security_hardening`  | Revokes direct EXECUTE on trigger functions from API roles          |
| 5 | `tejam_scope_signup_trigger`| Signup trigger only creates a profile when `raw_user_meta_data.app = 'tejam'` |
| 6 | `tejam_addresses`           | `tj_addresses` table for saved delivery addresses with owner-only RLS |

Only the `tj_` prefix is used, so TEJAM can share a Supabase project with other apps.

## Security model

- Prices and totals are computed in `tj_create_order`. The client sends product IDs and quantities only.
- Stock is decremented atomically with `SELECT ... FOR UPDATE` inside the same transaction. A failed item rolls back the whole order.
- Orders cannot be inserted, updated or deleted directly. Clients must use the RPC functions.
- Order status transitions are validated server-side in `tj_update_order_status`.
- `profiles.role` cannot be changed by the user. The `tj_guard_profile` trigger blocks it unless the caller is an admin or a privileged database role.
- Stores cannot approve or block themselves (`tj_guard_store`).
- Signup accepts only `customer` or `seller`. `admin` is never assignable from the client.
- Expired products (`expires_at < today`) are hidden by RLS and rejected by `tj_create_order`.
- Cash is the only payment method. No fake payment confirmation exists.

## Creating the first admin (run once, as the database owner)

Replace the email with the account you registered. Run this in the SQL editor,
where you connect as `postgres`. The role guard trusts that role.

```sql
update public.tj_profiles
set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

Do not expose this as an API endpoint or a UI button.

## Storage

Product and store images go to the public bucket `tejam` under `<user-id>/<file>`.
The policies allow a signed-in user to write only inside their own folder.
