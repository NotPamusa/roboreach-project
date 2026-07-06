/**
 * app/[lang]/(app)/editions/editions-list.tsx
 *
 * Client side list of editions with a live search filter. The parent
 * server page fetches the rows and passes them down already sorted
 * (open editions first) and flagged with the user's membership.
 *
 * Filtering happens entirely in the browser: the edition catalog is tiny
 * (a handful of yearly workshops), so there is no need for server search.
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";

export interface EditionListItem {
  id: string;
  name: string;
  year: number;
  location: string | null;
  finished: boolean;
  closed: boolean;
  joined: boolean;
}

interface EditionsListProps {
  lang: string;
  editions: EditionListItem[];
  labels: {
    findLabel: string;
    searchPlaceholder: string;
    noEditions: string;
    noResults: string;
    chipJoined: string;
    chipClosed: string;
    chipFinished: string;
  };
}

export function EditionsList({ lang, editions, labels }: EditionsListProps) {
  const [query, setQuery] = useState("");

  // Case insensitive match against name, location and year.
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? editions.filter(
        (edition) =>
          edition.name.toLowerCase().includes(needle) ||
          (edition.location ?? "").toLowerCase().includes(needle) ||
          String(edition.year).includes(needle)
      )
    : editions;

  return (
    <section>
      {/* Section label and search box share one row, stacking on mobile */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
        <SectionLabel>{labels.findLabel}</SectionLabel>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={labels.searchPlaceholder}
          aria-label={labels.findLabel}
          className="w-full sm:w-64 bg-[#090e1a] border border-d-border rounded-md px-3 py-1.5 text-sm text-d-text-muted placeholder:text-d-text-dim focus:outline-none focus:border-d-blue-bright focus:text-d-text"
        />
      </div>

      {editions.length === 0 ? (
        <p className="text-[12px] text-d-text-muted py-2">
          {labels.noEditions}
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-[12px] text-d-text-muted py-2">
          {labels.noResults}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((edition) => (
            <li key={edition.id}>
              <Link
                href={`/${lang}/editions/${edition.id}`}
                className={`flex items-center justify-between gap-3 p-4 rounded-lg bg-[#090e1a]/60 border border-d-border hover:border-d-border-bright transition-all ${
                  edition.closed ? "opacity-60" : ""
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-d-text truncate">
                    {edition.name}
                  </div>
                  <div className="text-[11px] text-d-text-muted truncate">
                    {edition.year}
                    {edition.location ? ` · ${edition.location}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {edition.joined && (
                    <Chip variant="green">{labels.chipJoined}</Chip>
                  )}
                  {edition.closed && (
                    <Chip variant="muted">{labels.chipClosed}</Chip>
                  )}
                  {edition.finished && (
                    <Chip variant="dim">{labels.chipFinished}</Chip>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
