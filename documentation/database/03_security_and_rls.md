# Security, RLS, and Permissions

Security in RoboReach relies on PostgreSQL's Row-Level Security (RLS) combined with explicitly granted column privileges. The API is strictly locked down by default.

## 1. Explicit Grants (Least Privilege)
The project `config.toml` has `auto_expose_new_tables = false`. This means even if RLS policies allow access to a row, PostgREST will deny access unless `GRANT` statements explicitly allow it.
*   **Column Filtering**: Grants are used to hide sensitive columns from the API. For example, `GRANT SELECT` on `editions` explicitly excludes `join_code`. The client simply cannot query this field, regardless of their role; teachers and admins read the code through the role-checked `get_join_code()` RPC instead.
*   **Role Revocation**: The `anon` role has **zero** grants on tables like `rovs`. Everything requires an authenticated session.

## 2. Anonymous Sign-in Strategy
Guests (users who click "Play as Guest") are handled using Supabase's native Anonymous Sign-in:
1.  The client calls `supabase.auth.signInAnonymously()`.
2.  Supabase provisions a real `auth.uid()` and an `authenticated` JWT.
3.  The `handle_new_user` trigger fires, sees the user is anonymous, and provisions a `profiles` row with a fallback username (`guest_xxxx`).
4.  The guest creates a ROV. The `owner_user_id` is set to their `auth.uid()`.
5.  If they later sign up, `supabase.auth.updateUser()` upgrades the account in-place. The `auth.uid()` stays the same, so they keep their ROV.

To prevent guests from joining editions or teams before upgrading their account, the schema includes a helper function:
```sql
CREATE FUNCTION is_anonymous_user() RETURNS BOOLEAN ...
```
This is used in `join_edition` and the `team_members` INSERT policy to explicitly block anonymous users.

## 3. Row-Level Security (RLS) Policies
Every table has RLS enabled. Policies are designed to isolate data based on edition membership.

*   **Profiles**: You can update your own profile. You can read profiles of anyone in the same edition as you.
*   **Editions**: Anyone can read the public metadata of an edition (to browse available workshops). Only admins can delete them.
*   **Memberships**: 
    *   `edition_members`: You can see fellow members of your edition. You can delete your own row to leave.
    *   `team_members`: You can see all teams in your edition. You can join a team if you are in the edition.
*   **ROVs**:
    *   You can read/update/delete ROVs where `owner_user_id` matches your UID.
    *   You can read/update/delete ROVs where `owner_team_id` is a team you belong to.

## 4. Security Definer Functions
Because RLS prevents students from directly inserting into `edition_members`, they use a `SECURITY DEFINER` function to join:
*   **`join_edition(edition_id, plaintext_code)`**: Runs with elevated privileges. It verifies the provided code against the stored one, checks expiration/closure, and ensures the user is not a guest. Only if all checks pass does it perform the `INSERT` into `edition_members`.

Similarly, **`generate_rov_token()`** uses `gen_random_uuid()` to create a secure 16-character token. A trigger ensures that even if a malicious client tries to `INSERT` a custom token into the `rovs` table, the server forcibly overwrites it with a securely generated one.
