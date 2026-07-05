-- =============================================================================
-- RoboReach - Relay service role grants
-- Migration: 002_relay_service_role_grants.sql
--
-- The WebSocket relay (relay/index.ts) connects with the service role key to:
--   1. Validate register tokens:      SELECT id FROM rovs WHERE token = ...
--   2. Mirror ROV presence:           UPDATE rovs SET online, last_alive
--   3. Mirror the pilot lock:         UPDATE rovs SET locked, locked_at
--   4. Clear stale flags at startup:  UPDATE ... WHERE online OR locked
--
-- This schema grants privileges explicitly per role (least privilege), and
-- service_role was never granted anything, so those queries currently fail
-- with "permission denied for table rovs". This migration grants exactly
-- what the relay needs and nothing more.
--
-- Note: service_role bypasses RLS, but table and column level privileges
-- still apply, which is why these grants are required.
-- =============================================================================

-- Schema usage, in case the platform default ever lacks it. Idempotent.
GRANT USAGE ON SCHEMA public TO service_role;

-- SELECT: token for the registration lookup, id for the WHERE filters of the
-- presence updates, online and locked for the startup cleanup filter.
GRANT SELECT (id, token, online, locked) ON public.rovs TO service_role;

-- UPDATE: only the presence and lock columns. The relay never edits names,
-- owners, or tokens.
GRANT UPDATE (online, last_alive, locked, locked_at) ON public.rovs TO service_role;
