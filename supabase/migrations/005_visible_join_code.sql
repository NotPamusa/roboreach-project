-- =============================================================================
-- RoboReach — Visible Join Code
-- Migration: 005_visible_join_code.sql
--
-- Join codes are no longer hashed. The original design stored only a
-- bcrypt hash, which meant the plaintext existed for one moment on the
-- teacher's screen and was gone on reload. In practice that was more
-- frustrating than protective: a leaked join code only lets someone
-- join an edition, and the teacher can already kick members and close
-- the edition to new joins. So the code is now stored as plaintext and
-- teachers can always read it back.
--
-- What changes:
--   1. rotate_join_code() stores the plaintext instead of a bcrypt hash.
--   2. join_edition() compares plain equality instead of crypt().
--      The comparison stays case sensitive and unchanged from the
--      student's point of view.
--   3. New get_join_code() lets teachers and admins read the current
--      code. The join_code column stays excluded from client column
--      grants, so students still cannot select it; the only read path
--      is this role-checked function.
--   4. Existing hashed codes are cleared. A hash cannot be turned back
--      into its plaintext, so teachers apply a fresh code once.
--
-- The join_code_set generated column from 004 keeps working unchanged,
-- since it only mirrors join_code IS NOT NULL.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. rotate_join_code: store the plaintext code directly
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

    -- Store the plaintext code. Teachers read it back via get_join_code().
    UPDATE public.editions
    SET    join_code             = p_plaintext_code,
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
    'Stores a new plaintext join code for an edition. Callable by teachers and admins only.';


-- -----------------------------------------------------------------------------
-- 2. join_edition: plain equality check instead of bcrypt comparison
--    (everything else is identical to the 000 definition)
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

    -- 4. Verify the plaintext code. Case sensitive, exact match.
    IF v_edition.join_code IS NULL
       OR v_edition.join_code <> p_plaintext_code THEN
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
-- 3. get_join_code: teachers and admins read the current code
--
-- The join_code column has no client SELECT grant, so this function is
-- the only way the web app can read it. Returns NULL when the edition
-- has no code or does not exist.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_join_code(
    p_edition_id    UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_role   public.role_type;
    v_code          TEXT;
BEGIN
    -- Verify the caller is a teacher or admin
    SELECT role INTO v_caller_role
    FROM   public.profiles
    WHERE  user_id = auth.uid();

    IF v_caller_role NOT IN ('teacher', 'admin') THEN
        RAISE EXCEPTION 'Only teachers and admins can read join codes.'
            USING ERRCODE = 'P0004';
    END IF;

    SELECT join_code INTO v_code
    FROM   public.editions
    WHERE  id = p_edition_id;

    RETURN v_code;
END;
$$;

COMMENT ON FUNCTION public.get_join_code IS
    'Returns the plaintext join code of an edition. Callable by teachers and admins only.';

GRANT EXECUTE ON FUNCTION public.get_join_code(UUID) TO authenticated;


-- -----------------------------------------------------------------------------
-- 4. Clear existing hashed codes: a bcrypt hash cannot be recovered, and
--    from now on join_edition compares plain equality, so old hashes
--    would never match anything a student could type.
-- -----------------------------------------------------------------------------
UPDATE public.editions
SET    join_code            = NULL,
       join_code_expires_at = NULL
WHERE  join_code IS NOT NULL;


-- Ask PostgREST to reload its schema cache so the new function is
-- immediately callable through the API.
NOTIFY pgrst, 'reload schema';
