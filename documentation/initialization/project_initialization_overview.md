# RoboReach Project Initialization

This document details the steps and commands used to bootstrap the RoboReach codebase from scratch, based on the architectural overview.

## 1. Next.js Foundation
We initialized the core framework using Next.js with the App Router, TypeScript, and Tailwind CSS.
*(This was equivalent to running `npx create-next-app@latest . --typescript --tailwind --eslint --app --use-npm`)*

## 2. Dependencies
We installed the necessary libraries for state management, database access, process management, and WebSockets:

```bash
# Runtime dependencies
npm install zustand @supabase/supabase-js pm2 ws

# Development dependencies
npm install -D @types/ws ts-node
```

## 3. UI Components (`shadcn`)
We set up `shadcn` to quickly scaffold accessible UI components using Tailwind CSS:

```bash
npx shadcn@latest init
npx shadcn@latest add button card
```

## 4. Boilerplate & Directory Structure
We built the folder structure required for our multi-service application:
- **`app/`**: Created the Next.js pages for `/(auth)/login`, `/lobby`, `/pilot/[rovId]`, and `/admin`.
- **`lib/`**: Set up the Supabase browser and server-side clients, a Zustand store for ROV state, and the browser-side WebSocket client.
- **`relay/`**: Created a standalone Node.js WebSocket server (`index.ts`, `registry.ts`, `types.ts`) to manage ROV-to-browser pairing and telemetry outside of the Next.js lifecycle.

## 5. Configuration Files
We generated the necessary config files to orchestrate the services locally and in production:
- **`ecosystem.config.js`**: PM2 configuration to run the Next.js app, WebSocket relay, and MediaMTX simultaneously.
- **`.env.example`**: Template for environment variables (Supabase keys, internal service URLs).
- **`mediamtx.yml`**: MediaMTX configuration mapping the RTSP camera streams to WebRTC endpoints.

## 6. Supabase Setup & Schema

Explained in more detail in:
- [Overview and Flow](../database/01_overview_and_flow.md)
- [Tables and Schema](../database/02_tables_and_schema.md)
- [Security and RLS](../database/03_security_and_rls.md)

A migration script (`000_initial_schema.sql`) was added to create:
- A custom `role_type` ENUM (`admin`, `teacher`, `student`).
- The core tables: `profiles`, `editions`, `edition_members`, `teams`, `team_members`, and `rovs`.
- A `rovs` table tracking lock state (`locked`, `locked_at`), connectivity (`online`), and heartbeats (`last_alive`).
- Triggers for user creation and updated timestamps.
- Row Level Security (RLS) policies for secure data access, including support for anonymous guest sign-ins.

The SQL was run on the supabase web app, and the schema was created.