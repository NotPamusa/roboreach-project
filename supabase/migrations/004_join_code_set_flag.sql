-- =============================================================================
-- RoboReach — Join Code Set Flag
-- Migration: 004_join_code_set_flag.sql
--
-- The join_code column stores a bcrypt hash and is deliberately excluded
-- from the client column grants, so the web app has no way to tell whether
-- an edition has a code configured at all. The teacher management page
-- needs exactly that one bit of information to show "code set" or
-- "no code yet" without ever exposing the hash itself.
--
-- This adds a generated boolean that mirrors join_code IS NOT NULL.
-- Being a STORED generated column it recomputes automatically whenever
-- rotate_join_code() updates join_code, with no trigger or app changes.
-- =============================================================================

ALTER TABLE public.editions
    ADD COLUMN join_code_set BOOLEAN
    GENERATED ALWAYS AS (join_code IS NOT NULL) STORED;

COMMENT ON COLUMN public.editions.join_code_set IS
    'True when a join code is configured. Generated from join_code so the client can show code status without reading the hash.';

-- Readable by logged-in clients only. Knowing that "a code exists" is
-- harmless, but anon has no use for it so it stays excluded.
GRANT SELECT (join_code_set) ON public.editions TO authenticated;

-- Ask PostgREST to reload its schema cache so the new column is
-- immediately selectable through the API.
NOTIFY pgrst, 'reload schema';
