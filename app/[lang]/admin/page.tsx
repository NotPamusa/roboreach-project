import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";

export default async function AdminPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold mb-6">{dict.admin.title}</h1>
      <p className="text-gray-500 mb-8">{dict.admin.manageUsers}</p>
    </div>
  );
}
