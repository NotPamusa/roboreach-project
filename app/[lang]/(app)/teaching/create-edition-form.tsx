/**
 * app/[lang]/(app)/teaching/create-edition-form.tsx
 *
 * Collapsed "New edition" button that expands in place into the creation
 * form (name, year, optional location). Submits through the createEdition
 * server action, which validates, inserts, adds the creator as a member
 * and redirects to the new edition's manage page.
 *
 * The join code is intentionally not part of this form: the manage page
 * the teacher lands on opens with the join code panel, which is the
 * natural place to generate and project it to the class.
 */

"use client";

import { useState, useTransition } from "react";
import { createEdition } from "./actions";

interface CreateEditionFormProps {
  lang: string;
  labels: {
    newEditionBtn: string;
    createTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    yearLabel: string;
    locationLabel: string;
    locationPlaceholder: string;
    createBtn: string;
    creating: string;
    cancelBtn: string;
    errorInvalidFields: string;
    errorGeneric: string;
  };
}

const inputClass =
  "w-full bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text-muted placeholder:text-d-text-dim focus:outline-none focus:border-d-blue-bright focus:text-d-text";

const fieldLabelClass = "text-[10px] text-d-text-dim mb-1";

export function CreateEditionForm({ lang, labels }: CreateEditionFormProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);

    // The transition keeps the button in its loading state until the
    // action either returns an error or redirects to the manage page.
    startTransition(async () => {
      const result = await createEdition(lang, formData);
      if (result?.error) {
        setError(
          result.error === "invalidFields"
            ? labels.errorInvalidFields
            : labels.errorGeneric
        );
      }
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors"
      >
        {labels.newEditionBtn}
      </button>
    );
  }

  return (
    <div
      className="rounded-lg p-5"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      <h2 className="text-[14px] font-medium text-d-text mb-4">
        {labels.createTitle}
      </h2>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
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
              name="name"
              required
              maxLength={128}
              placeholder={labels.namePlaceholder}
              className={inputClass}
            />
          </div>
          <div className="sm:w-28">
            <div className={fieldLabelClass}>{labels.yearLabel}</div>
            <input
              type="number"
              name="year"
              required
              min={2020}
              max={2100}
              defaultValue={new Date().getFullYear()}
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <div className={fieldLabelClass}>{labels.locationLabel}</div>
          <input
            type="text"
            name="location"
            maxLength={256}
            placeholder={labels.locationPlaceholder}
            className={inputClass}
          />
        </div>

        <div className="flex gap-2 mt-1">
          <button
            type="submit"
            disabled={pending}
            className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {pending ? labels.creating : labels.createBtn}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              setError(null);
            }}
            className="px-4 py-2 rounded-md border border-d-border text-d-text-muted hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50"
          >
            {labels.cancelBtn}
          </button>
        </div>
      </form>
    </div>
  );
}
