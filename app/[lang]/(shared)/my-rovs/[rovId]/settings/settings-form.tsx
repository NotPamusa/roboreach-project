"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { Eye, EyeOff, RefreshCw, Trash2, ArrowLeft } from "lucide-react";
import type { Dictionary } from "../../../../dictionaries";

/** The ROV row fields this form reads, as returned by the settings page query. */
interface Rov {
  id: string;
  name: string;
  token: string;
  online: boolean;
  locked: boolean;
  last_alive: string | null;
  locked_at: string | null;
  created_at: string | null;
}

export function SettingsForm({
  rov,
  lang,
  dict,
  backHref,
}: {
  rov: Rov;
  lang: string;
  dict: Dictionary;
  /** Where the back arrow and the post-delete redirect return to. The
   *  server resolves this from the ?from param (the page the user came
   *  from), falling back to the personal my-rovs list. */
  backHref: string;
}) {
  const router = useRouter();
  const supabase = createClient();

  const [name, setName] = useState(rov.name);
  const [token, setToken] = useState(rov.token);
  const [showToken, setShowToken] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(rov.online);

  useEffect(() => {
    const channel = supabase
      .channel(`rov-settings-status-${rov.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "rovs",
          filter: `id=eq.${rov.id}`,
        },
        (payload: { new: { online?: boolean } | null }) => {
          if (payload.new && typeof payload.new.online === "boolean") {
            setOnline(payload.new.online);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [rov.id, supabase]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingName(true);

    try {
      const { error } = await supabase
        .from("rovs")
        .update({ name })
        .eq("id", rov.id);

      if (error) throw error;
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save name");
    } finally {
      setSavingName(false);
    }
  };

  const handleRotateToken = async () => {
    if (!window.confirm("Are you sure you want to rotate the token? The existing token will become invalid immediately.")) {
      return;
    }
    setError(null);
    setRotatingToken(true);

    try {
      const { data, error } = await supabase.rpc("rotate_rov_token", {
        p_rov_id: rov.id,
      });

      if (error) throw error;
      setToken(data);
      setShowToken(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate token");
    } finally {
      setRotatingToken(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm("Are you sure you want to delete this ROV? This action cannot be undone.")) {
      return;
    }
    setError(null);
    setDeleting(true);

    try {
      const { error } = await supabase
        .from("rovs")
        .delete()
        .eq("id", rov.id);

      if (error) throw error;
      // Return the user to wherever they opened the settings from (resolved
      // by the server from the ?from param), falling back to the my-rovs list.
      router.push(backHref);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete ROV");
      setDeleting(false);
    }
  };

  function formatDate(dateStr: string | null) {
    if (!dateStr) return dict.rovSettings.never;
    try {
      return new Date(dateStr).toLocaleString(lang === "ca" ? "ca-ES" : lang === "es" ? "es-ES" : "en-US");
    } catch {
      return dateStr;
    }
  }

  return (
    <div className="sys p-8 backdrop-blur-md bg-d-surface/80 border-d-border shadow-2xl flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link
          href={backHref}
          className="p-2 rounded-md border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-all"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-xl font-medium text-d-text tracking-tight">
            {dict.rovSettings.title}
          </h1>
          <p className="text-xs text-d-text-dim mt-0.5">
            {rov.id}
          </p>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm">
          {error}
        </div>
      )}

      {/* Name Form */}
      <form onSubmit={handleSaveName} className="flex flex-col gap-2">
        <label className="text-[10px] text-d-text-dim uppercase tracking-[0.1em] font-semibold" htmlFor="rov-name">
          {dict.rovSettings.rovName}
        </label>
        <div className="flex gap-2">
          <input
            id="rov-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text-muted focus:outline-none focus:border-d-blue-bright focus:text-d-text"
            required
            maxLength={64}
          />
          <button
            type="submit"
            disabled={savingName || name === rov.name}
            className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {savingName ? dict.rovSettings.saving : dict.rovSettings.save}
          </button>
        </div>
      </form>

      <hr className="border-d-border" />

      {/* Device Token Section */}
      <div className="flex flex-col gap-2">
        <label className="text-[10px] text-d-text-dim uppercase tracking-[0.1em] font-semibold">
          {dict.rovSettings.token}
        </label>
        <div className="flex gap-2">
          <input
            type={showToken ? "text" : "password"}
            value={token}
            readOnly
            className="flex-1 bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm font-mono text-d-text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowToken(!showToken)}
            className="p-2 rounded-md border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-all"
            title={showToken ? dict.rovSettings.tokenHide : dict.rovSettings.tokenShow}
          >
            {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleRotateToken}
            disabled={rotatingToken}
            className="p-2 rounded-md border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-all disabled:opacity-50"
            title={dict.rovSettings.rotate}
          >
            <RefreshCw className={`w-4 h-4 ${rotatingToken ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <hr className="border-d-border" />

      {/* Info Section */}
      <div className="flex flex-col gap-3">
        <h2 className="text-[10px] text-d-text-dim uppercase tracking-[0.1em] font-semibold">
          {dict.rovSettings.infoTitle}
        </h2>
        <div className="grid grid-cols-2 gap-y-2 text-xs border border-d-border rounded-lg p-4 bg-[#090e1a]/40">
          <div className="text-d-text-muted">{dict.rovSettings.status}</div>
          <div className="font-medium">
            {online ? (
              <span className="text-d-green-bright flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-d-green-bright opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-d-green-bright"></span>
                </span>
                Online
              </span>
            ) : (
              <span className="text-d-red-bright flex items-center gap-1.5">
                <span className="relative inline-flex rounded-full h-2 w-2 bg-d-red-bright"></span>
                Offline
              </span>
            )}
          </div>

          <div className="text-d-text-muted">{dict.rovSettings.lockStatus}</div>
          <div className="font-medium text-d-text">
            {rov.locked ? "Locked" : "Unlocked"}
          </div>

          <div className="text-d-text-muted">{dict.rovSettings.lastAlive}</div>
          <div className="font-medium text-d-text">{formatDate(rov.last_alive)}</div>

          <div className="text-d-text-muted">{dict.rovSettings.lockedAt}</div>
          <div className="font-medium text-d-text">{formatDate(rov.locked_at)}</div>

          <div className="text-d-text-muted">{dict.rovSettings.created}</div>
          <div className="font-medium text-d-text">{formatDate(rov.created_at)}</div>
        </div>
      </div>

      <hr className="border-d-border" />

      {/* Danger Zone */}
      <div className="border border-d-red/35 rounded-lg p-4 bg-d-red/10 flex flex-col gap-4">
        <div>
          <h3 className="text-xs font-semibold text-d-red-bright uppercase tracking-[0.05em]">
            {dict.rovSettings.deleteTitle}
          </h3>
          <p className="text-xs text-d-text-muted mt-1">
            {dict.rovSettings.deleteWarning}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-d-red hover:bg-d-red/80 border border-d-red-bright text-d-text hover:text-white text-sm font-semibold transition-colors disabled:opacity-50"
        >
          <Trash2 className="w-4 h-4" />
          {deleting ? dict.rovSettings.deleting : dict.rovSettings.deleteBtn}
        </button>
      </div>
    </div>
  );
}
