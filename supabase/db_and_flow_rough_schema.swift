// @ts-nocheck
// .swift extension used to colour text while avoiding syntax error or other error annoying highlights, since this is a documentation file
//
// HISTORICAL DRAFT. This was the rough schema sketch made before the database
// was built. Several details changed in the final schema (the token is 16
// characters, not 32; anon_session_token was dropped in favour of Supabase
// Anonymous Sign-in; team membership lives in a team_members table). The
// actual schema is in supabase/migrations/ and documented in
// documentation/database/. Kept only as a record of the design process.

Table auth.users { //supabase auth table
  id uuid
  username string
  password sha256//? //handled by supabase
}

Table profiles { // rls: teacher or student can only see other profiles of their own edition/s
  user_id uuid
  role role_type // global role: 'admin', 'teacher', or 'student'. students get this on signup.

  username string

  name string
  surname string

  //whatever else for relationships
}

// NEW: junction table linking users to editions they've joined.
// a user can be a member of multiple editions (e.g. student repeating the program, or teacher running multiple).
// rls: rows only visible to the user themselves, members of the same edition, and teachers/admins.
Table edition_members {
  user_id uuid // -> profiles.user_id
  edition_id uuid // -> editions.id
  joined_at timestampz
  // kicked_at / active boolean if we want soft-removal, otherwise just delete the row to kick someone.
}

Table editions { // basic info visible to everyone (so students can browse and find theirs), but membership is private (edition_members rls)
  id uuid
  year integer
  name string // can include season or month or period
  location string

  // JOIN CODE (replaces old pre-created-credentials system)
  // a short alphanumeric code (e.g. 6 chars) that students enter when they want to join this edition.
  // once a student has joined, they never need it again — membership is stored in edition_members.
  // teachers can rotate this freely at any time; existing members are unaffected.
  // optional: join_code_expires_at so old codes auto-expire even if the teacher forgets to rotate.
  // the code is hashed at rest (same as a password); the teacher sees the plaintext once on creation/rotation.
  join_code string // hashed
  join_code_expires_at timestampz // nullable; if null, code never auto-expires (teacher relies on closing instead)

  finished boolean // set by teacher or admin once the edition ends.

  closed boolean // if true, no new members can join even with a valid code. rls enforces this.
  // teacher closes it once all students are in. can be re-opened temporarily if someone was missed.
  // default: false
}

Table teams {
  // group of students (typically 3 or 4) that build the rov together.
  // team rov is shared across members (all have access to control it, one at a time).
  // users can join multiple teams.

  id uuid
  name string
  edition_id uuid // -> editions.id
  // linking teams to an edition solves the listing problem:
  // "show me all teams I can join" = teams where edition_id is an edition the student is a member of.
  // rls can enforce that only edition members see/join teams in that edition.
}

Table rovs {
  name string // display name, not unique. editable by owner.

  token string // 32-character API token. used in esp32 code to register as 'rov' to the relay,
               // and by the client to claim/select it. generated server-side only (not client-editable).

  locked_at timestampz
  last_alive timestampz
  online boolean
  locked boolean // managed exclusively by the relay. concurrent lock attempts: see note below.
  // note on concurrent locks: supabase supports atomic updates with .update().eq('locked', false)
  // so we can do a conditional update and check how many rows were affected — only one caller wins.

  // ownership: a rov belongs to exactly one owner, which can be a user or a team.
  // using a polymorphic pattern here: one of owner_user_id / owner_team_id will be non-null.
  owner_user_id uuid // nullable -> profiles.user_id
  owner_team_id uuid // nullable -> teams.id
  // anonymous (guest) rov instances: owner_user_id and owner_team_id are both null.
  // the session cookie / localStorage token is the only thing tying them to a client.
  // if we want to recover anonymous rovs across sessions, we'd store an anon_session_token here.
  anon_session_token string // nullable; only set for guest-owned rovs
}

Ref: "public"."profiles"."user_id" - "auth"."users"."id"
Ref: "public"."profiles"."user_id" < "public"."edition_members"."user_id"
Ref: "public"."editions"."id" < "public"."edition_members"."edition_id"
Ref: "public"."editions"."id" < "public"."teams"."edition_id"

/*

=== ROLES ===

admin     — full access. creates teacher accounts. manages editions globally.
teacher   — creates and manages editions. can close/open/rotate join codes/kick members.
student   — self-registered. joins editions via join code. can create/control rovs and teams within their edition.
guest     — unauthenticated. can create and pilot a rov instance tied to their browser session only.


=== FLOW GRAPH ===

--- Admin ---
Creates teacher accounts

--- Teacher / Admin ---
Creates EDITION (year, name, location).
Shares the generated join_code with students out-of-band (email, printed sheet, etc.).
Can at any time:
  - Rotate the join code (existing members unaffected).
  - Set join_code_expires_at to auto-expire a leaked code.
  - Close the edition (closed=true) once all students are in — blocks new joins even with valid code.
  - Re-open temporarily if a student was missed.
  - Kick a member (delete their edition_members row).
  - Mark edition as finished when it ends.

--- Non-logged-in user ---
Landing page options:
  - Sign Up
  - Log In
  - Use as Guest

--- Sign Up (new student) ---
Student fills in: username, password, confirm password, name, surname. No email field. Email is created as username@roboreach.internal. Username must have restrictions (no spaces, not sure what else) because of this.
Account is created with role='student'.
Redirected to their profile / home page.
To join an edition, they go to "Join Edition" and enter the join code.
  - Server checks: code matches (hash compare), edition is not closed, code is not expired.
  - On success: edition_members row is created (user_id, edition_id, joined_at=now).
  - Student is now a member and never needs the code again.
  - ? Unsure if students should be able to leave, or only if teacher kicks.

--- Log In ---
username + password. Supabase validates auth with email + password, so @roboreach.internal is appended to username, invisibly, without user input or even knowing.

--- Home Page (student) ---
TODO. Maybe Home page is just the Edition selection/browsing page / see what editions the user is on or join if they're in none.
Can:
  - View and join teams within their edition (edition_members + teams.edition_id scopes this).
  - Create a team (within their edition).
  - Create and control their own rov instance.
  - Within a team page: create/control the team's shared rov instance.

--- Use as Guest ---
Guest page only. Can:
  - Create a rov instance linked to their anonymous session (token stored in localStorage).
  - Pilot it, exactly like a signed-in user would.
Cannot access editions, teams, chats, or any other features.

*/