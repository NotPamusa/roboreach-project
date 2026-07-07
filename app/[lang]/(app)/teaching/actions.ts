"use server";

/**
 * app/[lang]/(app)/teaching/actions.ts
 *
 * Server action that creates a new edition for a teacher or admin.
 *
 * Creation is a two step flow: insert the edition, then add the creator
 * as a member so the edition shows up on their Teaching dashboard
 * (membership is how the app links teachers to "their" editions).
 * The two inserts are not transactional, but the failure mode is benign:
 * an edition without its creator as member is exactly the state the
 * manage page recovers from with its "add me to this edition" card.
 *
 * On success the action redirects straight to the manage page, where the
 * join code panel is the first thing the teacher sees.
 */

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

/** Error codes returned to the client, mapped to translated labels there */
export type CreateEditionError = "invalidFields" | "generic";

export async function createEdition(
  lang: string,
  formData: FormData
): Promise<{ error: CreateEditionError } | void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  // Server actions are reachable by direct POST, so the role is verified
  // here as well, not just in the page that renders the form.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .single();

  if (profile?.role !== "teacher" && profile?.role !== "admin") {
    throw new Error("Unauthorized");
  }

  // Validation mirrors the database CHECK constraints so the user gets a
  // friendly message instead of a raw constraint violation.
  const name = String(formData.get("name") ?? "").trim();
  const yearRaw = String(formData.get("year") ?? "").trim();
  const location = String(formData.get("location") ?? "").trim();
  const year = Number(yearRaw);

  const nameValid = name.length >= 1 && name.length <= 128;
  const yearValid = Number.isInteger(year) && year >= 2020 && year <= 2100;
  const locationValid = location.length <= 256;

  if (!nameValid || !yearValid || !locationValid) {
    return { error: "invalidFields" };
  }

  // Insert the edition. RLS only allows this for teacher/admin roles.
  const { data: edition, error: insertError } = await supabase
    .from("editions")
    .insert({
      name,
      year,
      location: location.length > 0 ? location : null,
    })
    .select("id")
    .single();

  if (insertError) {
    console.error("createEdition: edition insert failed:", insertError);
    return { error: "generic" };
  }

  // Add the creator as a member so the edition appears on their dashboard.
  const { error: memberError } = await supabase
    .from("edition_members")
    .insert({ user_id: user.id, edition_id: edition.id });

  if (memberError) {
    // Not fatal: the manage page offers a one click recovery.
    console.error("createEdition: creator membership failed:", memberError);
  }

  redirect(`/${lang}/editions/${edition.id}/manage`);
}
