-- =============================================================================
-- RoboReach — Rotate ROV Token
-- Migration: 001_rotate_rov_token.sql
--
-- Add secure function to rotate ROV token.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.rotate_rov_token(p_rov_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    new_tok TEXT;
    is_owner BOOLEAN;
BEGIN
    -- Check if user is authenticated and owns the ROV
    -- (Or is team member if team-owned)
    SELECT (owner_user_id = auth.uid() OR (owner_team_id IS NOT NULL AND public.is_team_member(owner_team_id)))
    INTO is_owner
    FROM public.rovs
    WHERE id = p_rov_id;

    IF NOT COALESCE(is_owner, false) THEN
        RAISE EXCEPTION 'Not authorized to rotate token for this ROV';
    END IF;

    -- Generate new token
    new_tok := public.generate_rov_token();

    -- Update the token
    UPDATE public.rovs
    SET token = new_tok,
        updated_at = now()
    WHERE id = p_rov_id;

    RETURN new_tok;
END;
$$;

COMMENT ON FUNCTION public.rotate_rov_token(UUID) IS
    'Regenerates a secure API token for the specified ROV, checking user or team ownership. Returns the new token.';

GRANT EXECUTE ON FUNCTION public.rotate_rov_token(UUID) TO authenticated;
