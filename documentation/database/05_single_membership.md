# Single Membership for Students

Introduced by migration `007_single_membership.sql`.

## The rule

A **student** belongs to at most **one edition** and **one team** at a time. To switch, they must leave the current one first (leave team from the team page, leave edition from the edition page).

**Teachers and admins are exempt**: they keep participating in and moderating as many editions as they need.

## Why

The navbar shows "My edition" and "My team" entries that navigate straight to the student's edition and team pages. Those links are only unambiguous if there is exactly one of each. It also matches how the workshops actually run: a student attends one edition and works in one team.

## How it is enforced

Three layers, all in migration 007:

1. **`join_edition()` RPC**: raises SQLSTATE `P0008` when the caller already belongs to a different edition. Rejoining the same edition stays idempotent. This check runs before the code validation so the student gets the right message even with a wrong code.
2. **Trigger on `edition_members`** (`trg_edition_members_single_edition`): table level backstop with the same `P0008` error. It also covers the staff insert path, so a teacher cannot accidentally add a student to a second edition.
3. **Trigger on `team_members`** (`trg_team_members_single_team`): raises `P0009` when a student who is already in any team tries to join another. Before this migration, "one team per edition" was only a client side UX rule.

Both trigger functions are `SECURITY DEFINER` so they can read `profiles` and the membership tables without being limited by the caller's RLS visibility. They check the role of the row being inserted (`NEW.user_id`), so staff rows pass through untouched.

## Client error mapping

| SQLSTATE | Meaning | Where it surfaces |
| --- | --- | --- |
| `P0008` | Student already in another edition | Join edition form |
| `P0009` | Student already in a team | Join or create team buttons |

## Related behavior

* Leaving an edition (deleting the own `edition_members` row, allowed by the "self leave" RLS policy) also removes the student from their team in that edition, via the pre-existing `trg_edition_member_kicked` trigger.
* The `/my-team` page and the navbar rely on `LIMIT 1` queries against `edition_members` and `team_members`, which is safe because of this rule.
