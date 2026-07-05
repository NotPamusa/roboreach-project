"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

/**
 * Signs out the current user and redirects to the landing page.
 * This is a server action that can be called from a form submission.
 */
export async function signOut(lang: string) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(`/${lang}`);
}
