# Database Overview and Flow

This document provides a high-level overview of the RoboReach database architecture, user roles, and the general flow of how users interact with the system.

## 1. Architecture Summary

RoboReach uses **Supabase** (PostgreSQL) as its database and authentication provider. 
The core philosophy of the schema is **secure isolation**: users should only see what they need to see, and sensitive operations (like joining an edition or creating an API token for a ROV) are handled by secure, server-side functions rather than direct client inserts.

## 2. User Roles

The platform recognizes three main authenticated database roles (defined in the `role_type` ENUM):

*   **`admin`**: Full platform access. Can create teacher accounts and perform hard deletions.
*   **`teacher`**: Manages "Editions" (instances of the RoboReach program). Can create editions, close them, rotate join codes, and manage members.
*   **`student`**: The default role for self-registered users. Students join editions, form teams, and register ROVs.

### Anonymous/Guest Users
Guests are treated as authenticated users via Supabase's Anonymous Sign-in (`supabase.auth.signInAnonymously()`). They receive a real `auth.uid()` but have no associated email/password. 
Guests can create a personal ROV and pilot it, but they are **blocked** from viewing and joining editions or teams until they upgrade their account to a full student profile.

## 3. The General Flow

The lifecycle of the RoboReach database models real-world physical workshops.

### Step 1: Edition Creation
A `teacher` (or, like all examples with teachers, an `admin` can do it too) creates a new `edition` (e.g., "RoboReach Summer 2025 UdG"). The system generates a database row for the edition. The teacher generates a join code, stored as plaintext and readable back at any time by teachers and admins via the `get_join_code` RPC.

### Step 2: Sharing the Code
The teacher shares the plaintext join code with the students, likely in-person.

### Step 3: Account Creation / Guest Usage
Students arrive at the app. They can either:
1.  **Sign Up**: Create a full account with a username and password. The `handle_new_user` trigger automatically creates their `profiles` row.
2.  **Play as Guest**: Use anonymous sign-in. They bypass registration but are restricted to personal ROVs.

### Step 4: Joining an Edition
A full student user enters the plaintext join code. The app calls the `join_edition` RPC function. This function compares the provided code with the stored one, checks if the edition is closed or the code is expired, and if successful, adds the student to `edition_members`.

### Step 5: Forming Teams
Once inside an edition, students can see other members. They can create a `team` (scoped to that edition) and join it, creating rows in `team_members`.

### Step 6: Registering a ROV
A user (or a team) registers a `rov`. The database automatically generates a secure 16-character `token` via a trigger. This token is displayed to the user once, so they can flash it onto their ESP32 hardware. The ESP32 will use this token to authenticate with the separate WebSocket relay server for real-time control.
