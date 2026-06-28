import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";

export default async function PilotPage({
  params,
}: {
  params: Promise<{ lang: string; rovId: string }>;
}) {
  const { lang, rovId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div className="min-h-screen flex flex-col p-4 bg-black text-white">
      <header className="flex justify-between items-center mb-4">
        <h1 className="text-xl font-bold">
          {dict.pilot.piloting} {rovId}
        </h1>
        <button className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded">
          {dict.pilot.releaseRov}
        </button>
      </header>
      <main className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-gray-900 rounded-lg flex items-center justify-center border border-gray-800">
          {dict.pilot.primaryCamera}
        </div>
        <div className="bg-gray-900 rounded-lg flex items-center justify-center border border-gray-800">
          {dict.pilot.secondaryCamera}
        </div>
      </main>
      <footer className="mt-4 p-4 flex justify-center border-t border-gray-800">
        <div className="w-48 h-48 bg-gray-800 rounded-full flex items-center justify-center shadow-inner">
          {dict.pilot.joystick}
        </div>
      </footer>
    </div>
  );
}
