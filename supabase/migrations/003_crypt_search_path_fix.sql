-- =============================================================================
-- RoboReach — Crypt Search Path Fix
-- Migration: 003_crypt_search_path_fix.sql
--
-- Fix: join_edition() failed at the code check with "function crypt(text,
-- text) does not exist" (SQLSTATE 42883), surfaced in the app as the generic
-- join error.
--
-- Cause: Supabase projects ship with pgcrypto already enabled in the
-- "extensions" schema, so the CREATE EXTENSION IF NOT EXISTS in migration 000
-- was a no-op and crypt() / gen_salt() live in "extensions", not "public".
-- Both join_edition() and rotate_join_code() pin SET search_path = public
-- (to prevent search path hijacking), which makes the unqualified crypt()
-- calls unresolvable at runtime.
--
-- Fix: append "extensions" to the pinned search path of the two functions
-- that use pgcrypto. The extensions schema is managed by Supabase and normal
-- roles cannot create objects in it, so the hijack protection is preserved.
-- =============================================================================

ALTER FUNCTION public.join_edition(UUID, TEXT)
    SET search_path = public, extensions;

ALTER FUNCTION public.rotate_join_code(UUID, TEXT, TIMESTAMPTZ)
    SET search_path = public, extensions;
