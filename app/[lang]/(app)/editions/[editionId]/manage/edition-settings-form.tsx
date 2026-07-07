/**
 * app/[lang]/(app)/editions/[editionId]/manage/edition-settings-form.tsx
 *
 * Metadata editing for an edition: name, year and location. These are
 * exactly the columns the client is granted UPDATE on (besides the
 * lifecycle flags, which have their own panel). Validation mirrors the
 * database CHECK constraints so users see a friendly message instead of
 * a raw constraint violation.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface EditionSettingsFormProps {
  editionId: string;
  initial: {
    name: string;
    year: number;
    location: string | null;
  };
  labels: {
    nameLabel: string;
    yearLabel: string;
    locationLabel: string;
    saveBtn: string;
    savingBtn: string;
    savedNotice: string;
    errorInvalidFields: string;
    errorGeneric: string;
  };
}

const inputClass =
  "w-full bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text focus:outline-none focus:border-d-blue-bright";

const fieldLabelClass = "text-[10px] text-d-text-dim mb-1";

export function EditionSettingsForm({
  editionId,
  initial,
  labels,
}: EditionSettingsFormProps) {
  const router = useRouter();
  const supabase = createClient();

  const [name, setName] = useState(initial.name);
  const [year, setYear] = useState(String(initial.year));
  const [location, setLocation] = useState(initial.location ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const trimmedName = name.trim();
    const yearNumber = Number(year);
    const trimmedLocation = location.trim();

    // Same limits as the database CHECK constraints.
    const valid =
      trimmedName.length >= 1 &&
      trimmedName.length <= 128 &&
      Number.isInteger(yearNumber) &&
      yearNumber >= 2020 &&
      yearNumber <= 2100 &&
      trimmedLocation.length <= 256;

    if (!valid) {
      setError(labels.errorInvalidFields);
      return;
    }

    setSaving(true);

    const { error: updateError } = await supabase
      .from("editions")
      .update({
        name: trimmedName,
        year: yearNumber,
        location: trimmedLocation.length > 0 ? trimmedLocation : null,
      })
      .eq("id", editionId);

    if (updateError) {
      console.error("edition settings update failed:", updateError);
      setError(labels.errorGeneric);
      setSaving(false);
      return;
    }

    setSaving(false);
    setSaved(true);
    // Refresh so the header and chips reflect the new metadata.
    router.refresh();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg p-5 flex flex-col gap-3"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 min-w-0">
          <div className={fieldLabelClass}>{labels.nameLabel}</div>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={128}
            className={inputClass}
          />
        </div>
        <div className="sm:w-28">
          <div className={fieldLabelClass}>{labels.yearLabel}</div>
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            required
            min={2020}
            max={2100}
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <div className={fieldLabelClass}>{labels.locationLabel}</div>
        <input
          type="text"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          maxLength={256}
          className={inputClass}
        />
      </div>

      <div className="flex items-center gap-3 mt-1">
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? labels.savingBtn : labels.saveBtn}
        </button>
        {saved && (
          <span className="text-[11px]" style={{ color: "var(--d-green-bright)" }}>
            {labels.savedNotice}
          </span>
        )}
      </div>
    </form>
  );
}
