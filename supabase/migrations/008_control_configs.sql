-- =============================================================================
-- RoboReach — Custom Pilot Control Configurations
-- Migration: 008_control_configs.sql
--
-- Students can customize the pilot page's controls (rename the command each
-- button sends, rebind keys, swap the button pad for a joystick, and so on)
-- and save those setups. A setup is one JSON object (schema versioned by the
-- web app, see lib/controls/config.ts); the database stores it as an opaque
-- jsonb blob and never inspects its contents.
--
-- Sharing follows the edition join-code pattern the students already know:
-- the owner generates a short share code, a classmate types it in, and gets
-- their own independent COPY of the config. Copy semantics keeps RLS trivial
-- (owner-only rows, no cross-user SELECT) and means nobody's controls can
-- change under them because a classmate edited the original.
--
-- What this migration adds:
--   1. control_configs table (owner-only via RLS + column grants).
--   2. share_control_config(): owner mints a share code (server-generated).
--   3. import_control_config(): anyone with a valid code copies the config.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table
-- -----------------------------------------------------------------------------
CREATE TABLE public.control_configs (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Owner. Defaults to the caller so the client INSERT never names it
    -- (the column has no INSERT grant, see Section 4).
    owner_id    UUID        NOT NULL DEFAULT auth.uid()
                            REFERENCES public.profiles (user_id) ON DELETE CASCADE,

    -- Display name shown in the config picker and the editor.
    name        TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),

    -- The whole controls setup as one JSON object. The web app owns the
    -- schema and versions it with a "v" field; the database treats it as
    -- opaque. Size-capped so a buggy or hostile client cannot store blobs.
    config      JSONB       NOT NULL CHECK (pg_column_size(config) <= 16384),

    -- Share code (plaintext, like edition join codes since migration 005).
    -- NULL means the config is not currently shared. Unique so a code
    -- resolves to exactly one config.
    share_code            TEXT        UNIQUE,
    share_code_expires_at TIMESTAMPTZ,

    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.control_configs IS
    'Saved pilot control setups. One jsonb blob per setup, owner-only access, shared by copy via short-lived codes.';

-- Owner lookups (the config picker and the editor list by owner).
CREATE INDEX idx_control_configs_owner ON public.control_configs (owner_id);

-- Reuse the generic updated_at toucher from migration 000.
CREATE TRIGGER trg_control_configs_updated_at
    BEFORE UPDATE ON public.control_configs
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. RLS: strictly owner-only. Sharing never grants row access; it goes
--    through import_control_config(), which copies the row instead.
-- -----------------------------------------------------------------------------
ALTER TABLE public.control_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "control_configs: own rows readable"
    ON public.control_configs FOR SELECT
    TO authenticated
    USING (owner_id = auth.uid());

CREATE POLICY "control_configs: own rows insertable"
    ON public.control_configs FOR INSERT
    TO authenticated
    WITH CHECK (owner_id = auth.uid());

CREATE POLICY "control_configs: own rows updatable"
    ON public.control_configs FOR UPDATE
    TO authenticated
    USING  (owner_id = auth.uid())
    WITH CHECK (owner_id = auth.uid());

CREATE POLICY "control_configs: own rows deletable"
    ON public.control_configs FOR DELETE
    TO authenticated
    USING (owner_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 3. share_control_config: mint (or refresh) a share code for one config.
--
-- The code is generated server-side from an alphabet without look-alike
-- characters (no 0/O, 1/I/L), 6 chars, retried on the rare collision.
-- Codes expire after 7 days; sharing again just mints a fresh code.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.share_control_config(
    p_config_id     UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_alphabet  CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    v_code      TEXT;
    v_attempt   INT := 0;
BEGIN
    -- Only the owner can share a config.
    IF NOT EXISTS (
        SELECT 1 FROM public.control_configs
        WHERE  id = p_config_id AND owner_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Control config not found.'
            USING ERRCODE = 'P0010';
    END IF;

    -- Generate a unique 6-char code, retrying on collision (31^6 codes,
    -- so a retry is already unlikely and two are practically impossible).
    LOOP
        v_attempt := v_attempt + 1;
        v_code := '';
        FOR i IN 1..6 LOOP
            v_code := v_code
                || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::INT, 1);
        END LOOP;

        BEGIN
            UPDATE public.control_configs
            SET    share_code            = v_code,
                   share_code_expires_at = now() + interval '7 days'
            WHERE  id = p_config_id;
            EXIT;
        EXCEPTION
            WHEN unique_violation THEN
                IF v_attempt >= 5 THEN RAISE; END IF;
        END;
    END LOOP;

    RETURN v_code;
END;
$$;

COMMENT ON FUNCTION public.share_control_config IS
    'Mints a 7-day share code for one of the caller''s control configs and returns it.';

GRANT EXECUTE ON FUNCTION public.share_control_config(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. import_control_config: copy a shared config into the caller's account.
--
-- Anyone authenticated (including anonymous/guest sessions) with a valid,
-- unexpired code gets an independent copy they own. The original is never
-- exposed or linked; later edits on either side stay separate.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_control_config(
    p_code      TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_source    public.control_configs%ROWTYPE;
    v_new_id    UUID;
BEGIN
    -- Look up the shared config by code (case-insensitive: codes are
    -- displayed uppercase but students type in whatever case).
    SELECT * INTO v_source
    FROM   public.control_configs
    WHERE  share_code = upper(trim(p_code));

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid share code.'
            USING ERRCODE = 'P0011';
    END IF;

    IF v_source.share_code_expires_at IS NOT NULL
       AND v_source.share_code_expires_at < now() THEN
        RAISE EXCEPTION 'This share code has expired. Ask for a new one.'
            USING ERRCODE = 'P0012';
    END IF;

    -- Keep hoarding (and import loops) in check.
    IF (SELECT count(*) FROM public.control_configs
        WHERE owner_id = auth.uid()) >= 50 THEN
        RAISE EXCEPTION 'You have too many saved control configs. Delete some first.'
            USING ERRCODE = 'P0013';
    END IF;

    -- The copy: same name and config, owned by the caller, not shared.
    INSERT INTO public.control_configs (owner_id, name, config)
    VALUES (auth.uid(), v_source.name, v_source.config)
    RETURNING id INTO v_new_id;

    RETURN v_new_id;
END;
$$;

COMMENT ON FUNCTION public.import_control_config IS
    'Copies the control config behind a valid share code into the caller''s account and returns the new id.';

GRANT EXECUTE ON FUNCTION public.import_control_config(TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Column grants. share_code stays client-invisible (the only read path is
--    the RPC return value), matching the join_code pattern. owner_id has no
--    INSERT grant; its DEFAULT auth.uid() fills it.
-- -----------------------------------------------------------------------------
GRANT SELECT (id, owner_id, name, config, created_at, updated_at)
    ON public.control_configs TO authenticated;
GRANT INSERT (name, config)          ON public.control_configs TO authenticated;
GRANT UPDATE (name, config)          ON public.control_configs TO authenticated;
GRANT DELETE                         ON public.control_configs TO authenticated;

-- Ask PostgREST to reload its schema cache so the new table and functions
-- are immediately callable through the API.
NOTIFY pgrst, 'reload schema';
