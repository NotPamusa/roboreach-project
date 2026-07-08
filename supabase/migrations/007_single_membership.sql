-- =============================================================================
-- RoboReach — Single Membership for Students
-- Migration: 007_single_membership.sql
--
-- Product decision: a student belongs to at most ONE edition and ONE team
-- at a time. If they want to switch, they must leave the current one first.
-- This removes any ambiguity from the new "My edition" and "My team"
-- navigation entries, which always point to a single, well defined place.
--
-- Teachers and admins are exempt: they can keep participating in and
-- moderating multiple editions, exactly as before.
--
-- What changes:
--   1. join_edition() rejects a student who already belongs to a different
--      edition, with the new SQLSTATE P0008. Rejoining the same edition
--      stays idempotent (silent success), as it always was.
--   2. A BEFORE INSERT trigger on edition_members enforces the same rule
--      at the table level, so the staff insert path cannot accidentally
--      put a student into a second edition either.
--   3. A BEFORE INSERT trigger on team_members rejects a student who is
--      already in any team, with the new SQLSTATE P0009. Until now "one
--      team per edition" was only a UX rule in the client; this makes it
--      a hard guarantee (and, combined with the single edition rule, it
--      becomes one team globally).
--
-- New SQLSTATE codes the client maps to translated messages:
--   P0008  student already belongs to another edition
--   P0009  student already belongs to a team
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Trigger: one edition per student (table level backstop)
--
-- SECURITY DEFINER so the check can read profiles and edition_members
-- without being limited by the caller's RLS visibility.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_single_edition_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- The rule only applies to students; staff can join many editions.
    IF (SELECT role FROM public.profiles WHERE user_id = NEW.user_id) = 'student'
       AND EXISTS (
           SELECT 1 FROM public.edition_members
           WHERE  user_id = NEW.user_id
           AND    edition_id <> NEW.edition_id
       )
    THEN
        RAISE EXCEPTION 'Students can only be in one edition at a time. Leave the current edition first.'
            USING ERRCODE = 'P0008';
    END IF;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.enforce_single_edition_membership IS
    'Blocks inserting a student into a second edition. Staff are exempt.';

CREATE TRIGGER trg_edition_members_single_edition
    BEFORE INSERT ON public.edition_members
    FOR EACH ROW EXECUTE FUNCTION public.enforce_single_edition_membership();


-- -----------------------------------------------------------------------------
-- 2. Trigger: one team per student
--
-- No edition scoping needed: with the single edition rule above, "one team
-- anywhere" and "one team in your edition" are the same thing for students.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_single_team_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF (SELECT role FROM public.profiles WHERE user_id = NEW.user_id) = 'student'
       AND EXISTS (
           SELECT 1 FROM public.team_members
           WHERE  user_id = NEW.user_id
       )
    THEN
        RAISE EXCEPTION 'Students can only be in one team at a time. Leave the current team first.'
            USING ERRCODE = 'P0009';
    END IF;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.enforce_single_team_membership IS
    'Blocks inserting a student into a second team. Staff are exempt.';

CREATE TRIGGER trg_team_members_single_team
    BEFORE INSERT ON public.team_members
    FOR EACH ROW EXECUTE FUNCTION public.enforce_single_team_membership();


-- -----------------------------------------------------------------------------
-- 3. join_edition: explicit early check with a clean, user facing error
--
-- The trigger above would already block the insert, but checking here first
-- gives the student the "leave your edition first" message even when they
-- typed a wrong code, instead of a confusing "invalid code" error.
-- Everything after the new check is identical to the 005 definition.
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

    -- Students can only belong to one edition at a time. Membership in THIS
    -- edition is fine (the final insert is idempotent), any other blocks.
    -- join_edition is only ever called by students, so no role check needed.
    IF EXISTS (
        SELECT 1 FROM public.edition_members
        WHERE  user_id = auth.uid()
        AND    edition_id <> p_edition_id
    ) THEN
        RAISE EXCEPTION 'You already belong to another edition. Leave it before joining a new one.'
            USING ERRCODE = 'P0008';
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
    'Validates and processes a student joining an edition via plaintext join code. Enforces one edition per student.';
