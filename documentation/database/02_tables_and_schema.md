# Tables and Schema Detailed Breakdown

This document details the core tables that make up the initial RoboReach schema, their purpose, and key constraints.

## 1. `profiles`
**Purpose**: Maps 1:1 with Supabase's `auth.users` table to store application-specific user data.
*   **Key Columns**:
    *   `user_id` (UUID, PK): References `auth.users(id)`.
    *   `role` (ENUM): `admin`, `teacher`, or `student`.
    *   `username` (TEXT): Unique, regex-validated URL-safe handle.
    *   `name` / `surname` (TEXT): Nullable (to support anonymous guest users).
*   **Triggers**: 
    *   `handle_new_user()` fires automatically on `auth.users` INSERT to populate this table. If it's an anonymous user, it auto-generates a fallback username (e.g., `guest_a1b2c3d4`).

## 2. `editions`
**Purpose**: Represents a single run of the RoboReach workshop.
*   **Key Columns**:
    *   `name`, `year`, `location`: Metadata.
    *   `join_code` (TEXT): Stores the join code in **plaintext** (since migration 005). The column has no client SELECT grant; teachers and admins read it through the role-checked `get_join_code()` RPC.
    *   `join_code_expires_at` (TIMESTAMPTZ): Optional expiry timestamp.
    *   `closed`, `finished` (BOOLEAN): State flags to lock down the edition.
*   **Functions**:
    *   `rotate_join_code()`: Sets or replaces the code (teachers and admins only).
    *   `get_join_code()`: Returns the current code (teachers and admins only).

## 3. `edition_members`
**Purpose**: Junction table linking `profiles` to `editions`.
*   **Key Columns**:
    *   `user_id`, `edition_id` (Composite PK).
*   **Notes**: 
    *   Students cannot INSERT here directly. They must use the `join_edition(edition_id, plaintext_code)` RPC function which validates the code server-side.
    *   Students belong to **one edition at most** (since migration 007). The RPC and a table trigger reject a second membership with SQLSTATE `P0008`. Teachers and admins are exempt. See `05_single_membership.md`.

## 4. `teams`
**Purpose**: A group of students sharing a ROV.
*   **Key Columns**:
    *   `edition_id` (UUID): Teams are strictly scoped to a specific edition.
    *   `name` (TEXT): The team's display name.

## 5. `team_members`
**Purpose**: Junction table linking `profiles` to `teams`.
*   **Key Columns**:
    *   `user_id`, `team_id` (Composite PK).
*   **Constraints**: 
    *   You can only join a team if you are a member of the edition that the team belongs to.
    *   Students belong to **one team at most** (since migration 007). A trigger rejects a second membership with SQLSTATE `P0009`. See `05_single_membership.md`.

## 6. `rovs`
**Purpose**: Represents a physical (or simulated) ESP32 ROV.
*   **Ownership Model** (Polymorphic Nullable FK):
    *   `owner_user_id` (UUID): Set if this is a personal ROV (or a guest ROV).
    *   `owner_team_id` (UUID): Set if this is a team ROV.
    *   **Constraint**: `rovs_single_owner` ensures that exactly one of these is set, and never both.
*   **Key Columns**:
    *   `token` (TEXT): A cryptographically random 16-character string (enforced by a `CHECK (char_length(token) = 16)` constraint). Generated server-side by `generate_rov_token()`, forced onto every row by the `set_rov_token()` BEFORE INSERT trigger. Used by the hardware to connect to the relay.
    *   `online`, `last_alive`, `locked`, `locked_at`: State managed exclusively by the Node.js WebSocket Relay Server.

## 7. `control_configs`
**Purpose**: Saved pilot control setups (button/joystick/lever layouts, key bindings, and the command string each direction sends). Added by migration `008_control_configs.sql`. Full behavioral details are in `documentation/pilot_HUD/pilot_controls.md`.
*   **Key Columns**:
    *   `owner_id` (UUID): Defaults to `auth.uid()` so the client never sets it directly.
    *   `name` (TEXT): Display name (1-60 chars).
    *   `config` (JSONB): The whole controls setup as one opaque blob the database never inspects. Size-capped at 16 KB via `CHECK (pg_column_size(config) <= 16384)`.
    *   `share_code` (TEXT, UNIQUE), `share_code_expires_at` (TIMESTAMPTZ): Plaintext share code (like the edition join code) and its optional 7-day expiry. `NULL` means the config is not currently shared. `share_code` has no client SELECT grant.
*   **Notes**:
    *   RLS is strictly **owner-only** for SELECT/INSERT/UPDATE/DELETE. Sharing never grants cross-user row access.
    *   `share_control_config(config_id)` mints a 6-character share code; `import_control_config(code)` **copies** a shared config into the caller's account (never a live link). Anonymous guests may import.
