-- =============================================================================
-- RoboReach: Initial Database Schema
-- Migration: 000_initial_schema.sql
--
-- This file creates every table, type, index, trigger, and RLS policy that
-- makes up the first version of the RoboReach database.
--
-- Execution order matters, so dependencies (types, parent tables) come first.
-- =============================================================================


-- =============================================================================
-- SECTION 0: Extensions
-- These must be enabled before anything else because types and functions below
-- depend on them.
-- =============================================================================

-- pgcrypto: used to hash the edition join_code with crypt() / gen_salt().
-- We store only the hash at rest, just like a password.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- uuid-ossp: gives us uuid_generate_v4() as a portable default for UUID PKs.
-- (Supabase cloud already enables this by default, but we declare it explicitly
-- so local dev and fresh instances also have it.)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";


-- =============================================================================
-- SECTION 1: Custom Enum Types
-- =============================================================================

-- role_type: the global role assigned to every authenticated user.
--   admin   -> full platform access; creates teacher accounts.
--   teacher -> manages editions (create, close, rotate join codes, kick members).
--   student -> self-registered; joins editions via join code; creates/controls ROVs.
--
-- Note: guests use supabase.auth.signInAnonymously() and get a real auth.uid().
CREATE TYPE public.role_type AS ENUM ('admin', 'teacher', 'student');


-- =============================================================================
-- SECTION 2: Tables
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.1  profiles
--
-- One row per authenticated user, always in sync with auth.users.
-- Created automatically by the `handle_new_user` trigger (see Section 4).
--
-- RLS: every authenticated user can read their own row.
--      Within the same edition the full name/username of fellow members is
--      visible, but sensitive role info is hidden from other students.
--      Teachers/admins can read all profiles in their editions.
-- -----------------------------------------------------------------------------
CREATE TABLE public.profiles (
    -- Primary key mirrors auth.users.id so we can join without an extra look-up.
    user_id     UUID        PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,

    -- Global platform role. Defaults to 'student' on sign-up; admins can
    -- elevate to 'teacher' afterwards.
    role        public.role_type  NOT NULL DEFAULT 'student',

    -- Unique, URL-safe username (no spaces, ASCII only, enforced by CHECK below).
    -- Stored here as well as in auth.users so we can query it without a join.
    username    TEXT        NOT NULL UNIQUE
                            CHECK (username ~ '^[a-zA-Z0-9_\-]{3,32}$'),

    -- Display name (shown in UI, not used for login).
    name        TEXT        CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 64),
    surname     TEXT        CHECK (surname IS NULL OR char_length(surname) BETWEEN 1 AND 64),

    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE  public.profiles IS
    'One profile row per authenticated Supabase user. Created via trigger on auth.users.';
COMMENT ON COLUMN public.profiles.role IS
    'Global platform role: admin, teacher, or student. Never guest, since guests are unauthenticated.';
COMMENT ON COLUMN public.profiles.username IS
    'Unique, alphanumeric login handle. Must match ^[a-zA-Z0-9_-]{3,32}$.';


-- -----------------------------------------------------------------------------
-- 2.2  editions
--
-- An "edition" is one run of the RoboReach programme (e.g. "Taller PRESUB 2025 UdG").
-- Teachers create editions; students join them with a join code.
--
-- The join_code column stores only the HASHED value (bcrypt via pgcrypto).
-- The plaintext is shown to the teacher once on creation/rotation and never again.
--
-- RLS: basic edition metadata (year, name, location, closed flag) is readable
--      by everyone (anon + authenticated) so students can browse and find theirs.
--      The join_code (hash) and join_code_expires_at are only visible to
--      teachers and admins. Students never need to see the hash.
-- -----------------------------------------------------------------------------
CREATE TABLE public.editions (
    id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- Human-readable label (e.g. "Taller PRESUB").
    name        TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 128),

    -- Calendar year this edition belongs to (I assume it isn't split between two years. In that case just use start year).
    year        INTEGER     NOT NULL CHECK (year BETWEEN 2020 AND 2100),

    -- Physical location (city, campus, etc). e.g. "UdG"
    location    TEXT        CHECK (char_length(location) <= 256),

    -- -------------------------------------------------------------------------
    -- Join-code system
    --
    -- Teachers share the plaintext code (email, printed sheet, screen projector ...).
    -- We store only the bcrypt hash so a database leak cannot reveal the code.
    --
    -- Rotation: teacher calls `rotate_join_code(edition_id, new_code)` which
    -- hashes the new plaintext and overwrites this column. Existing members
    -- are unaffected (their edition_members row stays intact, code only needed to join).
    --
    -- Expiry: join_code_expires_at is nullable. NULL means the code never
    -- auto-expires and the teacher relies on closing the edition instead.
    -- -------------------------------------------------------------------------
    join_code               TEXT,       -- bcrypt hash of the plaintext code
    join_code_expires_at    TIMESTAMPTZ,-- NULL = no expiry

    -- finished: set by teacher/admin once the edition programme has ended.
    --           Purely informational, does not block any operations by itself.
    finished    BOOLEAN     NOT NULL DEFAULT false,

    -- closed: when true, no new students can join even with a valid code.
    --         Teachers close the edition once everyone is in, then can
    --         temporarily re-open it if someone was missed.
    closed      BOOLEAN     NOT NULL DEFAULT false,

    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE  public.editions IS
    'One edition = one physical run of the RoboReach programme. Created by teachers.';
COMMENT ON COLUMN public.editions.join_code IS
    'bcrypt hash of the plaintext join code shared out-of-band with students.';
COMMENT ON COLUMN public.editions.join_code_expires_at IS
    'Optional expiry for the join code. NULL = never expires.';
COMMENT ON COLUMN public.editions.closed IS
    'When true, the edition is closed to new members even with a valid code.';


-- -----------------------------------------------------------------------------
-- 2.3  edition_members
--
-- Junction table: one row per (user, edition) pair.
-- A student can belong to multiple editions (e.g. repeating the programme).
-- A teacher can belong to multiple editions they run.
--
-- Kicking a member = deleting their row here. Soft-removal is not implemented
-- by default (no kicked_at column), but can be added later if needed.
--
-- RLS: a user can always see their own memberships.
--      Members of the same edition can see each other (for team-building UX).
--      Teachers/admins can see all rows for their editions.
-- -----------------------------------------------------------------------------
CREATE TABLE public.edition_members (
    user_id     UUID        NOT NULL REFERENCES public.profiles  (user_id) ON DELETE CASCADE,
    edition_id  UUID        NOT NULL REFERENCES public.editions  (id)      ON DELETE CASCADE,

    -- When the student successfully entered the join code and became a member.
    joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Composite PK: one membership row per user per edition.
    PRIMARY KEY (user_id, edition_id)
);

COMMENT ON TABLE  public.edition_members IS
    'Junction table: links profiles to editions. One row = one active membership.';
COMMENT ON COLUMN public.edition_members.joined_at IS
    'Timestamp of when the user entered the join code and joined this edition.';


-- -----------------------------------------------------------------------------
-- 2.4  teams
--
-- A group of students (typically 3-4) who build and share one ROV together.
-- Teams are scoped to an edition so visibility is automatically edition-local.
--
-- All members of a team can control the team ROV (one at a time, enforced by
-- the relay's lock mechanism, not the DB).
--
-- Users can belong to multiple teams (one per edition, or even multiple within
-- the same edition if the teacher allows it).
--
-- RLS: teams are visible to all members of the same edition.
--      Creating/editing a team requires being a member of that edition.
-- -----------------------------------------------------------------------------
CREATE TABLE public.teams (
    id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- Display name chosen by the students (e.g. "Team Manta Ray").
    name        TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 128),

    -- The edition this team belongs to. Scoping teams to an edition keeps the
    -- RLS policies simple: "can you see this team?" = "are you in this edition?"
    edition_id  UUID        NOT NULL REFERENCES public.editions (id) ON DELETE CASCADE,

    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE  public.teams IS
    'A group of students sharing a ROV, scoped to one edition.';
COMMENT ON COLUMN public.teams.edition_id IS
    'The edition this team belongs to. Team visibility is scoped to edition members.';


-- -----------------------------------------------------------------------------
-- 2.5  team_members
--
-- Junction table: one row per (user, team) pair.
-- A user can be in multiple teams (across different editions, or same edition
-- if the teacher allows it).
--
-- RLS: readable by all members of the same edition.
-- -----------------------------------------------------------------------------
CREATE TABLE public.team_members (
    user_id     UUID        NOT NULL REFERENCES public.profiles (user_id) ON DELETE CASCADE,
    team_id     UUID        NOT NULL REFERENCES public.teams    (id)      ON DELETE CASCADE,

    joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (user_id, team_id)
);

COMMENT ON TABLE public.team_members IS
    'Junction table: links profiles to teams. A user may belong to many teams.';


-- -----------------------------------------------------------------------------
-- 2.6  rovs
--
-- One row per physical (or simulated) ROV. Owned by a single user OR a team
-- OR nobody (anonymous/guest session).
--
-- Ownership is modelled with a "polymorphic nullable FK" pattern:
--   - owner_user_id != NULL, owner_team_id = NULL   -> personal ROV
--   - owner_user_id = NULL,  owner_team_id != NULL   -> team ROV
--   - Both NULL (illegal)
--
-- The `token` column is the secret the ESP32 firmware uses to register with
-- the WebSocket relay. It is server-generated and never(?) exposed to the browser
-- after the moment of creation (treat like a password).
-- Like most services do, we show this as "*******..." unless the user presses "show token", in case they forgot.
--
-- Lock mechanism (managed exclusively by the relay server):
--   - `locked`    : true while a client has an active control session.
--   - `locked_at` : timestamp of when the lock was acquired.
--   - Atomic conditional update pattern: .update({locked: true}).eq('locked', false)
--     Only one caller wins the race; the relay checks rows_affected == 1.
--
-- RLS: owner (user or team member) can read/update.
--      Relay service uses the service-role key and bypasses RLS entirely.
--      Guests identify their ROV via supabase anonymous sign-in (gives them a userId just like signed in users)
-- -----------------------------------------------------------------------------
CREATE TABLE public.rovs (
    id                  UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- Human-readable display name. Not unique. Editable by the owner.
    name                TEXT        NOT NULL DEFAULT 'My ROV'
                                    CHECK (char_length(name) BETWEEN 1 AND 64),

    -- 16-character opaque API token used by the ESP32 to register with the relay.
    -- Generated server-side only. Stored in plaintext here because the relay
    -- needs to do a lookup by exact token value. No hash compare is needed,
    -- the token itself is the secret, and we control the server.
    token               TEXT        NOT NULL UNIQUE
                                    CHECK (char_length(token) = 16),

    -- -------------------------------------------------------------------------
    -- Ownership (nullable FK polymorphic pattern)
    -- -------------------------------------------------------------------------

    -- Personal ROV: this user owns it.
    owner_user_id       UUID        REFERENCES public.profiles (user_id) ON DELETE CASCADE,

    -- Team ROV: this team owns it. Only one of owner_user_id / owner_team_id
    -- should be non-null at any given time (enforced by CHECK constraint below).
    owner_team_id       UUID        REFERENCES public.teams    (id)      ON DELETE CASCADE,

    -- -------------------------------------------------------------------------
    -- Presence / lock state (written exclusively by the relay server)
    -- -------------------------------------------------------------------------

    -- True while the ESP32 is connected and sending heartbeats to the relay.
    online              BOOLEAN     NOT NULL DEFAULT false,

    -- Timestamp of the last heartbeat received from the ESP32.
    last_alive          TIMESTAMPTZ,

    -- True while a client has an active control session on this ROV.
    -- The relay uses an atomic conditional UPDATE ... WHERE locked = false
    -- so only one client can acquire the lock at a time.
    locked              BOOLEAN     NOT NULL DEFAULT false,

    -- When the current lock was acquired.
    locked_at           TIMESTAMPTZ,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Exactly one of (owner_user_id, owner_team_id) must be set.
    -- Both being non-null is illegal.
    CONSTRAINT rovs_single_owner CHECK (
        NOT ((owner_user_id IS NOT NULL AND owner_team_id IS NOT NULL) OR (owner_user_id IS NULL AND owner_team_id IS NULL))
    )
);

COMMENT ON TABLE  public.rovs IS
    'One row per ROV. Owned by either a user or a team.';
COMMENT ON COLUMN public.rovs.token IS
    'Secret API token used by the ESP32 firmware to register with the relay. Generated server-side only.';
COMMENT ON COLUMN public.rovs.locked IS
    'True while a client holds a control session. Set/cleared by the relay via atomic conditional UPDATE.';


-- =============================================================================
-- SECTION 3: Indexes
-- (Primary keys already create implicit B-tree indexes; these are extras.)
-- =============================================================================

-- Quickly resolve "which editions is this user a member of?"
CREATE INDEX idx_edition_members_user_id    ON public.edition_members (user_id);
-- Quickly resolve "who are the members of this edition?"
CREATE INDEX idx_edition_members_edition_id ON public.edition_members (edition_id);

-- Team look-ups by edition
CREATE INDEX idx_teams_edition_id           ON public.teams (edition_id);

-- Team-members look-ups by team or by user
CREATE INDEX idx_team_members_team_id       ON public.team_members (team_id);
CREATE INDEX idx_team_members_user_id       ON public.team_members (user_id);

-- ROV look-ups by owner (common for the "my ROVs" page)
CREATE INDEX idx_rovs_owner_user_id         ON public.rovs (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX idx_rovs_owner_team_id         ON public.rovs (owner_team_id) WHERE owner_team_id IS NOT NULL;

-- ROV look-up by token (used by the relay on every ESP32 registration)
CREATE INDEX idx_rovs_token                 ON public.rovs (token);

-- Editions: fast search by year or finished/closed state
CREATE INDEX idx_editions_year              ON public.editions (year);
CREATE INDEX idx_editions_closed_finished   ON public.editions (closed, finished);


-- =============================================================================
-- SECTION 4: Triggers & Helper Functions
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 4.1  updated_at auto-updater
--
-- Generic trigger function that sets updated_at = now() before any UPDATE.
-- Attached to every table that has an updated_at column.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_editions_updated_at
    BEFORE UPDATE ON public.editions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_teams_updated_at
    BEFORE UPDATE ON public.teams
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_rovs_updated_at
    BEFORE UPDATE ON public.rovs
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- -----------------------------------------------------------------------------
-- 4.2  Auto-create profile on new Supabase auth user
--
-- When auth.users gets a new row (student signs up), we automatically create
-- the matching public.profiles row with role = 'student'.
--
-- The username and display name are expected to be stored in
-- auth.users.raw_user_meta_data as:
--   { "username": "...", "name": "...", "surname": "..." }
-- The app must pass these as `data` in the supabase.auth.signUp() call.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER          -- runs as the function owner (postgres), not the caller
SET search_path = public  -- prevent search_path hijacking attacks
AS $$
BEGIN
    INSERT INTO public.profiles (user_id, role, username, name, surname)
    VALUES (
        NEW.id,
        'student',  -- all self-registered users start as students; admin elevates later
        COALESCE(
            NULLIF(NEW.raw_user_meta_data ->> 'username', ''),
            -- Fallback for anonymous sign-ins: a non-guessable display handle.
            -- The app should prompt the user to set a real username on upgrade.
            'guest_' || substring(replace(NEW.id::text, '-', ''), 1, 8)
        ),
        NULLIF(NEW.raw_user_meta_data ->> 'name',    ''),
        NULLIF(NEW.raw_user_meta_data ->> 'surname', '')
    );
    RETURN NEW;
END;
$$;

-- Fire after every new row in auth.users.
CREATE TRIGGER trg_on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- -----------------------------------------------------------------------------
-- 4.3  is_anonymous_user()
--
-- Returns TRUE if the current authenticated user is an anonymous (guest) session.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_anonymous_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT is_anonymous FROM auth.users WHERE id = auth.uid()),
        false
    );
$$;

COMMENT ON FUNCTION public.is_anonymous_user IS
    'Returns TRUE if the current authenticated user is an anonymous (guest) session.';


-- -----------------------------------------------------------------------------
-- 4.4  join_edition(p_edition_id, p_plaintext_code)
--
-- The single entry point for students joining an edition. Encapsulates all
-- validation so the client cannot bypass any check by calling the table directly.
--
-- Checks (in order):
--   1. Edition exists.
--   2. Edition is not closed.
--   3. Join code is not expired (if join_code_expires_at is set).
--   4. Plaintext code matches the stored bcrypt hash.
--   5. User is not already a member (idempotent, returns success silently).
--
-- On success, inserts a row into edition_members.
-- On any failure, raises an exception with a user-facing message.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_edition(
    p_edition_id        UUID,
    p_plaintext_code    TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_edition   public.editions%ROWTYPE;
BEGIN
    -- Anonymous users cannot join editions; they must upgrade to a real account first.
    IF public.is_anonymous_user() THEN
        RAISE EXCEPTION 'Please create an account before joining an edition.'
            USING ERRCODE = 'P0007';
    END IF;

    -- 1. Fetch the edition (raises NO_DATA_FOUND if it does not exist)
    BEGIN
        SELECT * INTO STRICT v_edition
        FROM   public.editions
        WHERE  id = p_edition_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE EXCEPTION 'Edition not found.'
                USING ERRCODE = 'P0006';
    END;

    -- 2. Check if the edition is closed to new members
    IF v_edition.closed THEN
        RAISE EXCEPTION 'This edition is closed and not accepting new members.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 3. Check if the join code has expired
    IF v_edition.join_code_expires_at IS NOT NULL
       AND v_edition.join_code_expires_at < now() THEN
        RAISE EXCEPTION 'The join code for this edition has expired. Ask your teacher for a new one.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Verify the plaintext code against the stored bcrypt hash.
    -- crypt(plaintext, stored_hash) re-hashes with the same salt and compares.
    IF v_edition.join_code IS NULL
       OR crypt(p_plaintext_code, v_edition.join_code) <> v_edition.join_code THEN
        RAISE EXCEPTION 'Invalid join code.'
            USING ERRCODE = 'P0003';
    END IF;

    -- 5. Insert membership (idempotent: do nothing if already a member)
    INSERT INTO public.edition_members (user_id, edition_id)
    VALUES (auth.uid(), p_edition_id)
    ON CONFLICT DO NOTHING;
END;
$$;

COMMENT ON FUNCTION public.join_edition IS
    'Validates and processes a student joining an edition via plaintext join code.';


-- -----------------------------------------------------------------------------
-- 4.5  rotate_join_code(p_edition_id, p_plaintext_code, p_expires_at)
--
-- Teachers call this to generate a new join code (or set one for the first time).
-- Only teachers/admins may call it, enforced by an explicit role check inside
-- the function AND by the RLS policy on editions.
--
-- Stores the bcrypt hash; the caller must display the plaintext to the teacher
-- immediately after this call and never again.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rotate_join_code(
    p_edition_id        UUID,
    p_plaintext_code    TEXT,
    p_expires_at        TIMESTAMPTZ DEFAULT NULL  -- pass NULL to clear any existing expiry
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_role   public.role_type;
BEGIN
    -- Verify the caller is a teacher or admin
    SELECT role INTO v_caller_role
    FROM   public.profiles
    WHERE  user_id = auth.uid();

    IF v_caller_role NOT IN ('teacher', 'admin') THEN
        RAISE EXCEPTION 'Only teachers and admins can rotate join codes.'
            USING ERRCODE = 'P0004';
    END IF;

    -- Hash the plaintext code with a fresh bcrypt salt and store it.
    -- gen_salt('bf') generates a blowfish (bcrypt) salt, computationally expensive
    -- by design, making brute-force attacks against a leaked hash much harder.
    UPDATE public.editions
    SET    join_code             = crypt(p_plaintext_code, gen_salt('bf')),
           join_code_expires_at  = p_expires_at,
           updated_at            = now()
    WHERE  id = p_edition_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Edition not found.'
            USING ERRCODE = 'P0005';
    END IF;
END;
$$;

COMMENT ON FUNCTION public.rotate_join_code IS
    'Hashes and stores a new join code for an edition. Callable by teachers and admins only.';


-- -----------------------------------------------------------------------------
-- 4.6  generate_rov_token()
--
-- Generates a cryptographically random 16-character alphanumeric token for a
-- new ROV. Called from the application server (or a Supabase Edge Function)
-- when creating a ROV, never from the browser directly.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_rov_token()
RETURNS TEXT
LANGUAGE sql
AS $$
    -- gen_random_uuid() is a built-in function that generates a UUID v4.
    -- We convert it to text, remove hyphens, and take the first 16 characters (64 bits of entropy).
    SELECT substring(replace(gen_random_uuid()::text, '-', ''), 1, 16);
$$;

COMMENT ON FUNCTION public.generate_rov_token IS
    'Returns a random 16-char alphanumeric token for use as a ROV API token.';


CREATE OR REPLACE FUNCTION public.set_rov_token()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Always overwrite whatever the client sent (or didn't send).
    -- generate_rov_token() uses gen_random_uuid() so this is cryptographically random.
    NEW.token := public.generate_rov_token();
    RETURN NEW;
END;
$$;

-- This trigger makes sure inserted ROVs don't contain user-generated tokens.
CREATE TRIGGER trg_rovs_set_token
    BEFORE INSERT ON public.rovs
    FOR EACH ROW EXECUTE FUNCTION public.set_rov_token();


-- -----------------------------------------------------------------------------
-- 4.7  handle_edition_member_kick()
--
-- When a user is kicked from an edition (their edition_members row is deleted),
-- they must also be removed from any teams within that edition to prevent
-- ghost access to team ROVs.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_edition_member_kick()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    DELETE FROM public.team_members
    WHERE user_id = OLD.user_id
    AND team_id IN (
        SELECT id FROM public.teams WHERE edition_id = OLD.edition_id
    );
    RETURN OLD;
END;
$$;

CREATE TRIGGER trg_edition_member_kicked
    AFTER DELETE ON public.edition_members
    FOR EACH ROW EXECUTE FUNCTION public.handle_edition_member_kick();


-- =============================================================================
-- SECTION 5: Row-Level Security (RLS)
--
-- All tables have RLS enabled. Policies follow the principle of least privilege:
-- grant the minimum access needed for each role.
--
-- Supabase JWT roles used:
--   anon          -> unauthenticated visitor / guest
--   authenticated -> any logged-in user (student, teacher, or admin)
--
-- Application-level role (public.profiles.role) is checked inside policy
-- expressions via helper functions to avoid code duplication.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper functions used inside RLS policies.
-- All are SECURITY DEFINER and STABLE so Postgres can inline/cache them.
-- -----------------------------------------------------------------------------

-- Returns the current user's role_type without repeating a subquery everywhere.
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.role_type
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.profiles WHERE user_id = auth.uid();
$$;

COMMENT ON FUNCTION public.current_user_role IS
    'Returns the role_type of the currently authenticated user. Used in RLS policies.';


-- Returns TRUE if the current user is a member of the given edition.
CREATE OR REPLACE FUNCTION public.is_edition_member(p_edition_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.edition_members
        WHERE user_id = auth.uid() AND edition_id = p_edition_id
    );
$$;

COMMENT ON FUNCTION public.is_edition_member IS
    'Returns TRUE if the current user is a member of the given edition.';


-- Returns TRUE if the current user is a member of the given team.
CREATE OR REPLACE FUNCTION public.is_team_member(p_team_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.team_members
        WHERE user_id = auth.uid() AND team_id = p_team_id
    );
$$;

COMMENT ON FUNCTION public.is_team_member IS
    'Returns TRUE if the current user is a member of the given team.';


-- =============================================================================
-- 5.1  profiles RLS
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Any authenticated user can read their own profile.
CREATE POLICY "profiles: own row readable"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

-- Members of the same edition can read each other's profile
-- (username, name, surname, all needed for team-building UX).
-- Admins and teachers can read any profile.
CREATE POLICY "profiles: edition-mates or staff readable"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        -- viewer and target share at least one edition
        EXISTS (
            SELECT 1 FROM public.edition_members em_viewer
            JOIN   public.edition_members em_target USING (edition_id)
            WHERE  em_viewer.user_id = auth.uid()
            AND    em_target.user_id = profiles.user_id
        )
        OR
        -- viewer is a teacher or admin
        public.current_user_role() IN ('teacher', 'admin')
    );

-- A user can update only their own name, surname, and username.
-- The role column is intentionally excluded, only admins can change roles (see below).
CREATE POLICY "profiles: own row updatable"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING  (user_id = auth.uid())
    WITH CHECK (
        user_id = auth.uid()
        -- Prevent self-elevation: the role column must not change.
        AND role = public.current_user_role()
    );

-- Admins can update any profile row (including the role column).
CREATE POLICY "profiles: admin full update"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING  (public.current_user_role() = 'admin')
    WITH CHECK (public.current_user_role() = 'admin');

-- No direct INSERT from the client: the handle_new_user() trigger inserts the row.
-- No DELETE from the client: Supabase handles auth.users deletion via CASCADE.


-- =============================================================================
-- 5.2  editions RLS
-- =============================================================================

ALTER TABLE public.editions ENABLE ROW LEVEL SECURITY;

-- Anyone (including guests) can read basic edition metadata (name, year, location,
-- closed, finished) so students can browse and find their edition.
-- Sensitive join_code columns are hidden via column-level GRANTs (Section 6).
CREATE POLICY "editions: public read"
    ON public.editions FOR SELECT
    TO anon, authenticated
    USING (true);

-- Only teachers and admins can create editions.
CREATE POLICY "editions: teacher/admin insert"
    ON public.editions FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() IN ('teacher', 'admin'));

-- Teachers and admins can update editions.
-- join_code changes go through rotate_join_code() (SECURITY DEFINER function).
CREATE POLICY "editions: teacher/admin update"
    ON public.editions FOR UPDATE
    TO authenticated
    USING  (public.current_user_role() IN ('teacher', 'admin'))
    WITH CHECK (public.current_user_role() IN ('teacher', 'admin'));

-- Only admins can hard-delete editions (all members/teams cascade away).
CREATE POLICY "editions: admin delete"
    ON public.editions FOR DELETE
    TO authenticated
    USING (public.current_user_role() = 'admin');


-- =============================================================================
-- 5.3  edition_members RLS
-- =============================================================================

ALTER TABLE public.edition_members ENABLE ROW LEVEL SECURITY;

-- A user can always see their own memberships (e.g. "which editions am I in?").
CREATE POLICY "edition_members: own rows readable"
    ON public.edition_members FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

-- Members of the same edition can see fellow members (for team-building UX).
CREATE POLICY "edition_members: same edition readable"
    ON public.edition_members FOR SELECT
    TO authenticated
    USING (public.is_edition_member(edition_id));

-- Teachers and admins can see all edition_members rows.
CREATE POLICY "edition_members: staff readable"
    ON public.edition_members FOR SELECT
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));

-- Students join an edition only through join_edition() (SECURITY DEFINER).
-- No direct INSERT is allowed from the client, only teachers/admins can bypass.
CREATE POLICY "edition_members: teacher/admin insert"
    ON public.edition_members FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() IN ('teacher', 'admin'));

-- Kicking a member = deleting their row. Only teachers and admins can do this.
CREATE POLICY "edition_members: teacher/admin delete"
    ON public.edition_members FOR DELETE
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));

-- Students can leave an edition by deleting their own row.
CREATE POLICY "edition_members: self leave"
    ON public.edition_members FOR DELETE
    TO authenticated
    USING (user_id = auth.uid());


-- =============================================================================
-- 5.4  teams RLS
-- =============================================================================

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

-- All members of an edition can see the teams in that edition.
CREATE POLICY "teams: edition members readable"
    ON public.teams FOR SELECT
    TO authenticated
    USING (
        public.is_edition_member(edition_id)
        OR public.current_user_role() IN ('teacher', 'admin')
    );

-- Any student in the edition can create a team within it.
CREATE POLICY "teams: edition member insert"
    ON public.teams FOR INSERT
    TO authenticated
    WITH CHECK (public.is_edition_member(edition_id));

-- Team members or teachers/admins can update the team name.
CREATE POLICY "teams: team member or staff update"
    ON public.teams FOR UPDATE
    TO authenticated
    USING (
        public.is_team_member(id)
        OR public.current_user_role() IN ('teacher', 'admin')
    )
    WITH CHECK (
        public.is_team_member(id)
        OR public.current_user_role() IN ('teacher', 'admin')
    );

-- Only teachers and admins can delete teams.
CREATE POLICY "teams: teacher/admin delete"
    ON public.teams FOR DELETE
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));


-- =============================================================================
-- 5.5  team_members RLS
-- =============================================================================

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

-- Edition members can see all team memberships within that edition
-- (so students know who is already on a team).
CREATE POLICY "team_members: edition members readable"
    ON public.team_members FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.teams t
            WHERE  t.id = team_id
            AND    public.is_edition_member(t.edition_id)
        )
        OR public.current_user_role() IN ('teacher', 'admin')
    );

-- Any edition member can join a team within that edition.
CREATE POLICY "team_members: edition member insert"
    ON public.team_members FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND NOT public.is_anonymous_user()
        AND EXISTS (
            SELECT 1 FROM public.teams t
            WHERE  t.id = team_id
            AND    public.is_edition_member(t.edition_id)
        )
    );

-- Teachers and admins can manually assign students to a team.
CREATE POLICY "team_members: teacher/admin insert"
    ON public.team_members FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() IN ('teacher', 'admin'));

-- A user can leave a team by deleting their own membership row.
CREATE POLICY "team_members: self leave"
    ON public.team_members FOR DELETE
    TO authenticated
    USING (user_id = auth.uid());

-- Teachers and admins can kick anyone from a team.
CREATE POLICY "team_members: teacher/admin delete"
    ON public.team_members FOR DELETE
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));


-- =============================================================================
-- 5.6  rovs RLS
-- =============================================================================

ALTER TABLE public.rovs ENABLE ROW LEVEL SECURITY;

-- A logged-in user can see their own personal ROVs.
CREATE POLICY "rovs: own user ROVs readable"
    ON public.rovs FOR SELECT
    TO authenticated
    USING (owner_user_id = auth.uid());

-- A logged-in user can see ROVs owned by a team they belong to.
CREATE POLICY "rovs: own team ROVs readable"
    ON public.rovs FOR SELECT
    TO authenticated
    USING (
        owner_team_id IS NOT NULL
        AND public.is_team_member(owner_team_id)
    );

-- Teachers and admins can see all ROVs.
CREATE POLICY "rovs: staff readable"
    ON public.rovs FOR SELECT
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));

-- A user can create a personal ROV for themselves.
-- The token must be generated by the server (Edge Function / service role),
-- not provided by the client.
CREATE POLICY "rovs: authenticated user insert"
    ON public.rovs FOR INSERT
    TO authenticated
    WITH CHECK (
        owner_user_id = auth.uid()
        AND owner_team_id IS NULL
    );

-- A team member can create a ROV on behalf of their team.
CREATE POLICY "rovs: team member insert"
    ON public.rovs FOR INSERT
    TO authenticated
    WITH CHECK (
        owner_team_id IS NOT NULL
        AND owner_user_id IS NULL
        AND public.is_team_member(owner_team_id)
    );

-- A user can update the name of their own personal ROV.
-- token and ownership columns may NOT be changed by the client (service role only).
CREATE POLICY "rovs: own user ROV update"
    ON public.rovs FOR UPDATE
    TO authenticated
    USING  (owner_user_id = auth.uid())
    WITH CHECK (owner_user_id = auth.uid());

-- A team member can update the name of their team's ROV.
CREATE POLICY "rovs: team member update"
    ON public.rovs FOR UPDATE
    TO authenticated
    USING  (owner_team_id IS NOT NULL AND public.is_team_member(owner_team_id))
    WITH CHECK (owner_team_id IS NOT NULL AND public.is_team_member(owner_team_id));

-- Teachers and admins can update the name of any ROV.
CREATE POLICY "rovs: staff update"
    ON public.rovs FOR UPDATE
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'))
    WITH CHECK (public.current_user_role() IN ('teacher', 'admin'));

-- An owner can delete their own personal ROV.
CREATE POLICY "rovs: own user ROV delete"
    ON public.rovs FOR DELETE
    TO authenticated
    USING (owner_user_id = auth.uid());

-- A team member can delete their team's ROV.
CREATE POLICY "rovs: team member delete"
    ON public.rovs FOR DELETE
    TO authenticated
    USING (owner_team_id IS NOT NULL AND public.is_team_member(owner_team_id));

-- Teachers and admins can delete any ROV.
CREATE POLICY "rovs: staff delete"
    ON public.rovs FOR DELETE
    TO authenticated
    USING (public.current_user_role() IN ('teacher', 'admin'));


-- =============================================================================
-- SECTION 6: Column-Level Grants
--
-- RLS controls which ROWS are visible; column-level grants further restrict
-- which COLUMNS each Supabase JWT role can read or write.
--
-- Because auto_expose_new_tables is NOT set in config.toml, the API roles
-- (anon, authenticated) default to NO privileges. Everything we want the
-- PostgREST API to expose must be explicitly granted here.
-- =============================================================================

-- Grant schema usage (required before any table/function grants take effect).
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- ── profiles ──────────────────────────────────────────────────────────────────
-- All columns are safe to expose to the owner or edition-mates.
GRANT SELECT                           ON public.profiles TO authenticated;
-- Only name, surname, and username are client-updatable; role is admin-only (give GRANT permission but control through POLICY).
GRANT UPDATE (username, name, surname, role) ON public.profiles TO authenticated;

-- ── editions ──────────────────────────────────────────────────────────────────
-- join_code is a hashed secret, never sent to the browser.
-- Teachers access it only via server-side / service-role calls.
GRANT SELECT (id, name, year, location, join_code_expires_at, finished, closed, created_at, updated_at)
    ON public.editions TO anon, authenticated;
GRANT INSERT                                                  ON public.editions TO authenticated;
GRANT UPDATE (name, year, location, finished, closed)         ON public.editions TO authenticated;
GRANT DELETE                                                  ON public.editions TO authenticated;

-- ── edition_members ───────────────────────────────────────────────────────────
GRANT SELECT, INSERT, DELETE ON public.edition_members TO authenticated;

-- ── teams ─────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, DELETE ON public.teams           TO authenticated;
GRANT UPDATE (name)          ON public.teams           TO authenticated;

-- ── team_members ──────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, DELETE ON public.team_members    TO authenticated;

-- ── rovs ──────────────────────────────────────────────────────────────────────
-- `token` is included for the owner so they can retrieve it when flashing their
-- ESP32. A stricter one-time-display design would drop it from this grant and
-- return it only at creation time, but the token can be rotated at any point,
-- so repeated reads by the owner are acceptable here.
GRANT SELECT (id, name, token, owner_user_id, owner_team_id, online, last_alive, locked, locked_at, created_at, updated_at)
    ON public.rovs TO authenticated;
GRANT INSERT             ON public.rovs TO authenticated;
GRANT UPDATE (name)      ON public.rovs TO authenticated;
GRANT DELETE             ON public.rovs TO authenticated;

-- ── sequences (needed for UUID defaults in some Postgres configurations) ──────
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ── RPC functions (callable via PostgREST /rpc/ endpoint) ────────────────────
GRANT EXECUTE ON FUNCTION public.join_edition(UUID, TEXT)                  TO authenticated;
GRANT EXECUTE ON FUNCTION public.rotate_join_code(UUID, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_rov_token()                      TO authenticated;
-- current_user_role, is_edition_member, is_team_member are SECURITY DEFINER
-- helper functions used only inside other SECURITY DEFINER functions and RLS
-- policies, so no client-facing grant is needed.


-- =============================================================================
-- END OF MIGRATION 000_initial_schema.sql
-- =============================================================================
