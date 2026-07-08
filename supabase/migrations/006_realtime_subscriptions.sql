-- =============================================================================
-- RoboReach - Real-Time Subscriptions
-- Migration: 006_realtime_subscriptions.sql
--
-- Enables database real-time subscriptions for the rovs table to allow live
-- status updates in the client user interface.
--
-- What changes:
--   1. Ensures the REPLICA IDENTITY on the public.rovs table is set to DEFAULT.
--      This is required so Postgres includes the row's primary key (id) in
--      the write-ahead logs, enabling client-side filtering by id in the
--      real-time subscription.
--   2. Enables Postgres Replication by adding the public.rovs table to the
--      supabase_realtime publication.
-- =============================================================================

-- Ensure the replica identity is set to DEFAULT so primary key is present in the WAL
ALTER TABLE public.rovs REPLICA IDENTITY DEFAULT;

-- Add the rovs table to the supabase_realtime publication
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'rovs'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.rovs;
    END IF;
END $$;

-- Notify PostgREST to reload schema cache
NOTIFY pgrst, 'reload schema';
