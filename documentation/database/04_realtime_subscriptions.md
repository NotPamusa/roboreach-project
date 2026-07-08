# Database Real-Time Subscriptions

This document details how RoboReach achieves real-time UI updates (such as live ROV online/offline status) using database subscriptions, explaining the technical choices and reasoning behind the architecture.

## 1. The Core Problem

When an ROV connects or disconnects, the relay server updates the status of the ROV in the database. The client UI (for example, the "My ROVs" page or the "Team ROVs" list) needs to reflect this status immediately. 

If the page is static:
* The user must manually refresh (F5) or click update buttons to see if their ROV is connected.
* This creates a poor user experience, especially when debugging connection issues with physical hardware.

To solve this, we need a mechanism to stream state updates from the server to the browser automatically.

## 2. Technology Choices & Comparison

We evaluated three potential architectural approaches to solve this:

### Approach A: Supabase Realtime (The Chosen Solution)
Supabase allows clients to subscribe directly to PostgreSQL changes (INSERT, UPDATE, DELETE) over WebSockets.

* **How it works:** When a row changes in the `rovs` table, Postgres generates a write-ahead log (WAL). Supabase's Realtime server decodes this log and broadcasts it to subscribed clients over a single WebSocket channel.
* **Why it fits:** 
  * **Low latency:** Updates reach the browser in milliseconds.
  * **Unified stack:** Bypasses the need for custom WebSocket rooms on our Next.js server.
  * **Respects RLS:** Supabase Realtime automatically respects Row-Level Security (RLS) policies, ensuring users only receive status updates for ROVs they are permitted to view.

### Approach B: Client-Side Polling
The browser periodically requests status updates (e.g., every 5 seconds) via an HTTP request or Next.js Server Action.

* **Why it was rejected:**
  * **Latency:** There is a delay between the state changing and the next poll tick.
  * **High Resource Consumption:** Many clients querying the database constantly creates significant API and database load, which does not scale well.

### Approach C: Relay Server WebSocket Subscriptions
The browser could open a WebSocket to the relay server to ask about the status of the ROVs in the list.

* **Why it was rejected:**
  * **Complexity:** While the Pilot HUD page already does this for active piloting, keeping a separate WebSocket open for each ROV in a list (or managing a multi-room protocol in the relay) introduces substantial overhead.
  * **Split State:** If the database is the source of truth, routing status updates through a separate path makes the architecture harder to maintain.

---

## 3. Implementation Example: ROV Status Dot

The live connection status is implemented in the Client Component `<RovStatusDot>` at `components/rov-status-dot.tsx`. 

### The Subscription Flow

1. The page loads and fetches the initial status on the server.
2. The browser mounts the client-side `<RovStatusDot>` with the initial state.
3. The component registers a subscription to Postgres changes on the `rovs` table, filtered to its specific `rovId`:

```typescript
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function RovStatusDot({ rovId, initialOnline }) {
  const [online, setOnline] = useState(initialOnline);

  useEffect(() => {
    const supabase = createClient();

    const channel = supabase
      .channel(`rov-status-${rovId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "rovs",
          filter: `id=eq.${rovId}`,
        },
        (payload) => {
          if (payload.new && typeof payload.new.online === "boolean") {
            setOnline(payload.new.online);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [rovId]);

  // Renders green pulsing dot if online, static red dot if offline
}
```

---

## 4. Enabling Realtime in Supabase

For PostgreSQL changes to be broadcast, two configurations must be applied to the database:

### 1. Set Table Replica Identity
For real-time subscriptions with filters (like `id=eq.${rovId}`) to work, Postgres needs to write the filter key (primary key) into the Write-Ahead Log. By default, tables must have a replica identity configured:

```sql
ALTER TABLE public.rovs REPLICA IDENTITY DEFAULT;
```

If the replica identity is set to `NOTHING` or not configured correctly, the client will connect successfully but will never receive any data payloads.

### 2. Enable Replication on the Table
The table must be added to the `supabase_realtime` publication. This can be done in the Supabase Dashboard UI:
1. Navigate to **Database** -> **Replication** -> **Source**.
2. Enable replication for the `rovs` table.

Alternatively, this can be done via SQL command:

```sql
ALTER PUBLICATION supabase_realtime ADD TABLE public.rovs;
```

