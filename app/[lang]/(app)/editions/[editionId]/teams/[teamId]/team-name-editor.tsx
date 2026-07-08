/**
 * app/[lang]/(app)/editions/[editionId]/teams/[teamId]/team-name-editor.tsx
 *
 * The team page's title. For team members (and staff) it swaps into an
 * inline rename form, mirroring the rename flow of the teacher's teams
 * panel. RLS allows the update for team members and staff only, so the
 * canRename flag is a UI convenience, not the security boundary.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface TeamNameEditorProps {
  teamId: string;
  name: string;
  canRename: boolean;
  labels: {
    renameBtn: string;
    saveBtn: string;
    savingBtn: string;
    cancelBtn: string;
    errorGeneric: string;
  };
}

export function TeamNameEditor({
  teamId,
  name,
  canRename,
  labels,
}: TeamNameEditorProps) {
  const router = useRouter();
  const supabase = createClient();

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    const trimmed = draftName.trim();
    if (trimmed.length === 0 || trimmed.length > 128) return;

    setError(null);
    setSaving(true);

    const { error: updateError } = await supabase
      .from("teams")
      .update({ name: trimmed })
      .eq("id", teamId);

    if (updateError) {
      console.error("team rename failed:", updateError);
      setError(labels.errorGeneric);
      setSaving(false);
      return;
    }

    setSaving(false);
    setEditing(false);
    router.refresh();
  };

  return (
    <div className="flex flex-wrap items-center gap-2 mt-1">
      {editing ? (
        <>
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            maxLength={128}
            autoFocus
            className="flex-1 min-w-0 sm:max-w-xs bg-[#0d1a2e] border border-d-border rounded-md px-3 py-1.5 text-[15px] text-d-text focus:outline-none focus:border-d-blue-bright"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || draftName.trim().length === 0}
            className="text-[11px] font-medium px-3 py-1.5 rounded bg-d-blue border border-d-blue-bright text-[#e0f0ff] transition-colors disabled:opacity-50"
          >
            {saving ? labels.savingBtn : labels.saveBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setDraftName(name);
            }}
            disabled={saving}
            className="text-[11px] font-medium px-3 py-1.5 rounded border border-d-border text-d-text-muted hover:text-d-text transition-colors disabled:opacity-50"
          >
            {labels.cancelBtn}
          </button>
        </>
      ) : (
        <>
          <h1 className="text-lg font-medium text-d-text">{name}</h1>
          {canRename && (
            <button
              type="button"
              onClick={() => {
                setDraftName(name);
                setEditing(true);
              }}
              className="text-[11px] font-medium px-2.5 py-1 rounded border border-d-border text-d-text-muted hover:text-d-text transition-colors"
            >
              {labels.renameBtn}
            </button>
          )}
        </>
      )}
      {error && (
        <span className="text-[11px] text-[#f87171] w-full">{error}</span>
      )}
    </div>
  );
}
