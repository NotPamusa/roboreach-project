/**
 * app/[lang]/(shared)/layout.tsx
 *
 * Layout for pages shared by guests and full accounts (currently /my-rovs
 * and its settings pages). The chrome adapts to who is visiting:
 *
 *   - Full account: regular <Navbar> (same as the (app) pages). No
 *     <EnsureSession> wrapper, since it would flash its client-side spinner
 *     while re-checking a session the server already knows exists.
 *   - Guest or no session yet: <GuestNavbar> plus <EnsureSession>, which
 *     creates the anonymous Supabase session before rendering children.
 *
 * Both variants get the rising bubbles background and the footer.
 */

import { notFound } from "next/navigation";
import { hasLocale, getDictionary } from "../dictionaries";
import { getCachedUser } from "@/lib/supabase/queries";
import Navbar from "@/components/navbar";
import GuestNavbar from "@/components/guest-navbar";
import Footer from "@/components/footer";
import { EnsureSession } from "@/components/ensure-session";
import { BubblesLayer } from "@/components/bubbles-layer";

export default async function SharedLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  // Detect the visitor type server-side. Same check as proxy.ts. The
  // request-scoped cache shares this lookup with the navbar and pages.
  const user = await getCachedUser();
  const isFullUser =
    !!user &&
    user.is_anonymous !== true &&
    user.app_metadata?.provider !== "anonymous";

  const shell = (
    <div className="flex flex-col min-h-screen relative overflow-hidden bg-d-bg">
      <BubblesLayer />

      {isFullUser ? (
        <Navbar lang={lang} dict={dict} />
      ) : (
        <GuestNavbar lang={lang} dict={dict} />
      )}

      <main className="relative z-10 flex-1 flex flex-col overflow-auto">
        {children}
      </main>

      <Footer dict={dict} />
    </div>
  );

  // Only guests need the client-side anonymous session bootstrap.
  return isFullUser ? shell : <EnsureSession>{shell}</EnsureSession>;
}
