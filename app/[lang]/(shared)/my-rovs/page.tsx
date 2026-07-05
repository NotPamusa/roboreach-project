/**
 * app/[lang]/(shared)/my-rovs/page.tsx
 *
 * Page that displays the user's personally owned ROVs, or offers to create
 * one if they don't own any. Serves both guests and full accounts, the
 * (shared) layout picks the right navbar.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { createRovInstance } from "./actions";
import { Settings } from "lucide-react";

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function MyRovsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();

  let rovs: any[] = [];
  if (user) {
    const { data } = await supabase
      .from("rovs")
      .select("id, name, online")
      .eq("owner_user_id", user.id);
    if (data) {
      rovs = data;
    }
  }

  const createRovInstanceWithLang = createRovInstance.bind(null, lang);

  return (
    <div className="flex flex-col flex-1 px-6 py-12 max-w-lg mx-auto w-full justify-center">
      <div className="sys p-8 backdrop-blur-md bg-d-surface/80 border-d-border shadow-2xl">
        <h1 className="text-xl font-medium text-d-text mb-6 tracking-tight text-center">
          {dict.myRovs.title}
        </h1>

        {rovs.length === 0 ? (
          <div className="flex flex-col items-center gap-6 text-center">
            <p className="text-sm text-d-text-muted">
              {dict.myRovs.noRov}
            </p>
            <form action={createRovInstanceWithLang} className="w-full">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-d-blue border border-d-blue-bright text-[#e0f0ff] font-medium text-sm hover:bg-[#182a42] hover:text-d-text transition-colors"
              >
                {dict.myRovs.createRov}
              </button>
            </form>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {rovs.map((rov) => (
              <div
                key={rov.id}
                className="flex items-center justify-between p-4 rounded-lg bg-[#090e1a]/60 border border-d-border hover:border-d-border-bright transition-all"
              >
                <div className="flex items-center gap-3">
                  {/* Status dot */}
                  <span className="relative flex h-2 w-2">
                    {rov.online ? (
                      <>
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-d-green-bright opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-d-green-bright"></span>
                      </>
                    ) : (
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-d-red-bright"></span>
                    )}
                  </span>

                  <span className="text-sm font-medium text-d-text">
                    {rov.name}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <Link
                    href={`/${lang}/pilot/${rov.id}`}
                    className="px-3 py-1.5 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text font-medium text-[11px] tracking-wider uppercase transition-colors"
                  >
                    {dict.myRovs.pilot}
                  </Link>

                  <Link
                    href={`/${lang}/my-rovs/${rov.id}/settings`}
                    className="p-2 rounded-md border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-all animate-none"
                    title={dict.myRovs.settings}
                  >
                    <Settings className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
