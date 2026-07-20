# The General Flow

## Edition Creation
A `teacher` (or, like all examples with teachers, an `admin` can do it too) creates a new `edition` (e.g., "RoboReach Summer 2025 UdG"). The system generates a database row for the edition. The teacher generates a join code, stored as plaintext and readable back at any time by teachers and admins via the `get_join_code` RPC.

## Sharing the Code
The teacher shares the plaintext join code with the students, likely in-person.

## Account Creation / Guest Usage
Students arrive at the app. They can either:
1.  **Sign Up**: Create a full account with a username and password. The `handle_new_user` trigger automatically creates their `profiles` row.
2.  **Play as Guest**: Use anonymous sign-in. They bypass registration but are restricted to personal ROVs.

## Joining an Edition
A full student user enters the plaintext join code. The app calls the `join_edition` RPC function. This function compares the provided code with the stored one, checks if the edition is closed or the code is expired, and if successful, adds the student to `edition_members`.

## Forming Teams
Once inside an edition, students can see other members. They can create a `team` (scoped to that edition) and join it, creating rows in `team_members`.

## Registering a ROV
A user (or a team) registers a `rov`. The database automatically generates a secure 16-character `token` via a trigger. This token is displayed to the user once, so they can flash it onto their ESP32 hardware. The ESP32 will use this token to authenticate with the separate WebSocket relay server for real-time control.



# Flow diagram - Guest

## Landing:
User starts at landing page. Clicks "continue as guest". User is sent to Guest page. Around here check if user is authenticated (either regular user credentials or anonymous account), and make an anonymous sign-up if not.

## Guest page:
Shows section with the guest's owned ROV instance: ROV Name, green/red dot to show online/offline status, "PILOT ROV" button to pilot page, Settings (gear icon) button to rov settings page.

If guest doesn't own a rov instance, show different section: "You don't own any ROV instance yet". and below "Create ROV instance". Create rov instance sends user to the settings page for this rov instance (same page as gear icon). 

## ROV settings page:

When going to the rov instance settings page, if you're creating the rov, the ROV name and token are automatically filled (either with a default value -for name="rov-1"-, or automatically with the already existing supabase trigger function -for token-).

User can modify the rov name, rotate the token, and below, see a section with other info about the rov (online status, lock status, last_alive, locked_at...)
User can also delete the rov with a big red button below this. When rov is deleted, user is sent back to previous page.

## Pilot page:
The "PILOT ROV" button opens the fullscreen pilot HUD: live video (pool cameras plus the ROV's onboard camera), drive controls (buttons, keyboard, joystick and lever widgets, or a game controller), telemetry readouts and a firmware log console. The disconnect button safely stops the ROV and returns the user to the page they came from. The HUD is documented in documentation/pilot_HUD/pilot_controls.md, and the underlying protocol in documentation/ws-communication/protocol.md.