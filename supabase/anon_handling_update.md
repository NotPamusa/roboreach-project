# Anonymous guest handling: migration plan (applied)

> **Historical document.** This is the analysis and plan that led to switching guests from the raw `anon` role to Supabase Anonymous Sign-in. The changes described here have been applied to the database and the app. Kept as a record of the reasoning; the current state is documented in documentation/database/.

## Problem

### 1. Guest ROV read policy is too broad

```sql
CREATE POLICY "rovs: guest own anon ROV readable"
    ON public.rovs FOR SELECT TO anon
    USING (anon_session_token IS NOT NULL);
```

This lets any anonymous visitor read every guest ROV in the table, not just their own. The comment acknowledges this and says "the application layer is responsible for always filtering" — but that's a fragile guarantee that one missing .eq() call in the app would break. There's no per-request identity for the anon JWT role, which makes enforcing this at the DB level awkward with the current design. The cleanest fix is to use Supabase anonymous sign-in instead: guests get a real auth.uid() (persisted in their browser), their ROV gets owner_user_id set like any other user, and the existing authenticated policies cover them. The anon_session_token column and this policy disappear entirely. If you want to keep the cookie approach, you'd need to pass the session token as a Postgres session variable (set_config) and read it back in the policy — doable but messier.

### 2. No guest INSERT policy or grant

There's no INSERT policy for anon and no GRANT INSERT ON rovs TO anon. Guests literally cannot create ROVs through the API right now. Related to point 1 — the anonymous sign-in approach resolves both at once.

## Solution: switching to Supabase Anonymous Sign-in

The core idea: instead of using the anon JWT role for guests, you call supabase.auth.signInAnonymously() client-side. Supabase creates a real entry in auth.users with is_anonymous = true, giving the guest a real auth.uid(). They become authenticated from Postgres's perspective, so your existing authenticated RLS policies cover them. The entire anon_session_token mechanism disappears.

When a guest later decides to register, you call supabase.auth.updateUser({ email, password }) — Supabase upgrades the same row in auth.users (setting is_anonymous = false), and the user keeps their ROVs because the foreign key never changes.

There are four areas to update: the schema, the trigger, the RLS policies, and the app.

### Schema changes

Remove anon_session_token and its index from rovs. Also make name and surname nullable — anonymous users won't have them, and this also resolves issue #8:

```sql
-- rovs: remove anonymous session tracking column (now handled by auth.uid())
ALTER TABLE public.rovs DROP COLUMN anon_session_token;
-- (the partial index on anon_session_token is dropped automatically with the column)

-- profiles: allow null name/surname for anonymous users and incomplete signups
ALTER TABLE public.profiles ALTER COLUMN name    DROP NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN surname DROP NOT NULL;
-- Update the CHECK constraints to allow null (BETWEEN rejects nulls anyway)
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_name_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_surname_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_name_check
    CHECK (name    IS NULL OR char_length(name)    BETWEEN 1 AND 64);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_surname_check
    CHECK (surname IS NULL OR char_length(surname) BETWEEN 1 AND 64);
```

### Trigger update

The handle_new_user trigger fires for anonymous sign-ins too — but raw_user_meta_data will be empty, so username/name/surname would all be null. username is still NOT NULL UNIQUE, so we generate a fallback. Name and surname are now nullable so those pass through fine:

```sql
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (user_id, role, username, name, surname)
    VALUES (
        NEW.id,
        'student',
        COALESCE(
            NULLIF(NEW.raw_user_meta_data ->> 'username', ''),
            -- Fallback for anonymous sign-ins: a non-guessable display handle.
            -- The app should prompt the user to set a real username on upgrade.
            'guest_' || substring(replace(NEW.id::text, '-', ''), 1, 8)
        ),
        NULLIF(NEW.raw_user_meta_data ->> 'name',    ''),  -- NULL for anonymous users
        NULLIF(NEW.raw_user_meta_data ->> 'surname', '')   -- NULL for anonymous users
    );
    RETURN NEW;
END;
$$;
```

### New helper function

Add a helper that RLS policies and server functions can use to distinguish anonymous authenticated users from real ones:

```sql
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

-- No client-facing grant needed; used only internally in policies and functions.
```

### RLS changes

Remove the old anon policy on rovs (it's now unnecessary and was the broken one):

```sql
DROP POLICY "rovs: guest own anon ROV readable" ON public.rovs;
```

Block anonymous users from joining editions — add a guard inside join_edition (the SECURITY DEFINER function is the only INSERT path into edition_members for non-staff, so this is the right place):

```sql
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

    BEGIN
        SELECT * INTO STRICT v_edition
        FROM   public.editions
        WHERE  id = p_edition_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE EXCEPTION 'Edition not found.'
                USING ERRCODE = 'P0006';
    END;

    IF v_edition.closed THEN
        RAISE EXCEPTION 'This edition is closed and not accepting new members.'
            USING ERRCODE = 'P0001';
    END IF;

    IF v_edition.join_code_expires_at IS NOT NULL
       AND v_edition.join_code_expires_at < now() THEN
        RAISE EXCEPTION 'The join code for this edition has expired. Ask your teacher for a new one.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_edition.join_code IS NULL
       OR crypt(p_plaintext_code, v_edition.join_code) <> v_edition.join_code THEN
        RAISE EXCEPTION 'Invalid join code.'
            USING ERRCODE = 'P0003';
    END IF;

    INSERT INTO public.edition_members (user_id, edition_id)
    VALUES (auth.uid(), p_edition_id)
    ON CONFLICT DO NOTHING;
END;
$$;
```

Block anonymous users from joining teams — update the team_members INSERT policy:

```sql
DROP POLICY "team_members: edition member insert" ON public.team_members;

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
```

### Grants

Remove the broken anon grants on rovs (the table is now entirely authenticated-only):

```sql
REVOKE ALL ON public.rovs FROM anon;
-- Keep USAGE on schema for anon in case you ever add other public endpoints
GRANT USAGE ON SCHEMA public TO anon;
```

### App-side changes

Three callsites to update:

```
"Use as Guest" button  →  supabase.auth.signInAnonymously()
                          then redirect to guest/ROV page as normal

"Sign Up" form         →  supabase.auth.signUp({ email, password, options: { data: { username, name, surname } } })
                          (unchanged from before)

"Upgrade guest account" → supabase.auth.updateUser({ email: '...', password: '...' })
                          then prompt user to set username/name/surname via profile update
                          (Supabase merges the anonymous session into the new account in-place)
```

The guest's ROV survives the upgrade untouched because owner_user_id stays the same UUID throughout.
