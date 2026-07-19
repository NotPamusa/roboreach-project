"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import type { Dictionary } from "../../dictionaries";

// ─── Username validation ─────────────────────────────────────────────────────
// Only allow letters, numbers and underscores — no spaces or special chars,
// because the username becomes part of an internal email address.
const USERNAME_RE = /^[a-zA-Z0-9_]+$/;

// ─── Types ───────────────────────────────────────────────────────────────────
type Mode = "login" | "signup";

interface LoginFormProps {
  lang: string;
  dict: Dictionary; // Full dictionary; only dict.auth.* keys are used here
}

// ─── Component ───────────────────────────────────────────────────────────────
export function LoginForm({ lang, dict }: LoginFormProps) {
  const router = useRouter();

  // Form mode: login (default) or signup
  const [mode, setMode] = useState<Mode>("login");

  // Shared fields
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Signup-only fields (hidden in login mode)
  const [name, setName] = useState("");
  const [surname, setSurname] = useState("");

  // UI state
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Supabase browser client (lazy singleton per component mount)
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Converts a bare username to the internal email Supabase expects. */
  const toEmail = (u: string) => `${u.trim().toLowerCase()}@roboreach.internal`;

  /** Resets all fields and clears errors when switching mode. */
  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setUsername("");
    setPassword("");
    setName("");
    setSurname("");
    setShowPassword(false);
  };

  // ── Submit: Login ──────────────────────────────────────────────────────────
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!USERNAME_RE.test(username.trim())) {
      setError(dict.auth.usernameHint);
      return;
    }

    setLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: toEmail(username),
        password,
      });

      if (error) throw error;

      router.push(`/${lang}/home`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  // ── Submit: Sign-up ────────────────────────────────────────────────────────
  // Handles two cases:
  //   1. Anonymous guest upgrading to a full account: uses updateUser() so the
  //      same auth.users UUID is preserved and any ROVs stay linked.
  //   2. Fresh visitor with no session: uses signUp() to create a new account.
  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Client-side username validation
    if (!USERNAME_RE.test(username.trim())) {
      setError(dict.auth.usernameHint);
      return;
    }

    setLoading(true);

    try {
      // Check whether the current session belongs to an anonymous guest.
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      const isAnonymous = currentUser?.is_anonymous === true;

      if (isAnonymous) {
        // ── Upgrade path: convert anonymous session in-place ──────────
        // updateUser() upgrades the existing auth.users row (setting
        // is_anonymous = false) without changing the UUID, so the
        // owner_user_id FK on any ROVs created as a guest still points
        // to this same user.
        const { error: upgradeErr } = await supabase.auth.updateUser({
          email: toEmail(username),
          password,
          data: {
            full_name: `${name.trim()} ${surname.trim()}`,
            name: name.trim(),
            surname: surname.trim(),
            username: username.trim().toLowerCase(),
          },
        });

        if (upgradeErr) throw upgradeErr;

        // The handle_new_user trigger only fires on INSERT into auth.users,
        // not on UPDATE, so the profile row still has the guest placeholder
        // values. Update it directly.
        const { error: profileErr } = await supabase
          .from("profiles")
          .update({
            username: username.trim().toLowerCase(),
            name: name.trim(),
            surname: surname.trim(),
          })
          .eq("user_id", currentUser.id);

        if (profileErr) throw profileErr;

      } else {
        // ── Fresh sign-up path (no existing anonymous session) ────────
        const { error } = await supabase.auth.signUp({
          email: toEmail(username),
          password,
          options: {
            // Store display name + surname in user_metadata so the
            // handle_new_user trigger can populate the profiles table.
            data: {
              full_name: `${name.trim()} ${surname.trim()}`,
              name: name.trim(),
              surname: surname.trim(),
              username: username.trim().toLowerCase(),
            },
          },
        });

        if (error) throw error;

        // Sign in immediately after sign-up so the user lands on home
        const { error: loginErr } = await supabase.auth.signInWithPassword({
          email: toEmail(username),
          password,
        });

        if (loginErr) throw loginErr;
      }

      router.push(`/${lang}/home`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed");
    } finally {
      setLoading(false);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const isSignup = mode === "signup";

  return (
    <form
      onSubmit={isSignup ? handleSignup : handleLogin}
      className="flex flex-col gap-4"
      noValidate
    >
      {/* ── Error banner ─────────────────────────────────────────────────── */}
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg border text-sm"
          style={{
            background: "rgba(139,32,32,0.25)",
            borderColor: "var(--d-red-bright)",
            color: "#f87171",
          }}
        >
          {error}
        </div>
      )}

      {/* ── Sign-up only: Name + Surname ─────────────────────────────── */}
      {isSignup && (
        <div className="flex flex-col gap-4">
          {/* First name */}
          <div className="flex flex-col gap-1.5 flex-1">
            <label
              className="text-[10px] uppercase tracking-[0.1em] font-medium"
              style={{ color: "var(--d-text-dim)" }}
              htmlFor="auth-name"
            >
              {dict.auth.name}
            </label>
            <input
              id="auth-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={dict.auth.namePlaceholder}
              required={isSignup}
              autoComplete="given-name"
              className="rounded-md px-3 py-2 text-sm focus:outline-none transition-colors"
              style={{
                background: "#090e1a",
                border: "0.5px solid var(--d-border)",
                color: "var(--d-text-muted)",
              }}
              onFocus={(e) =>
                (e.target.style.borderColor = "var(--d-blue-bright)")
              }
              onBlur={(e) =>
                (e.target.style.borderColor = "var(--d-border)")
              }
            />
          </div>

          {/* Last name */}
          <div className="flex flex-col gap-1.5 flex-1">
            <label
              className="text-[10px] uppercase tracking-[0.1em] font-medium"
              style={{ color: "var(--d-text-dim)" }}
              htmlFor="auth-surname"
            >
              {dict.auth.surname}
            </label>
            <input
              id="auth-surname"
              type="text"
              value={surname}
              onChange={(e) => setSurname(e.target.value)}
              placeholder={dict.auth.surnamePlaceholder}
              required={isSignup}
              autoComplete="family-name"
              className="rounded-md px-3 py-2 text-sm focus:outline-none transition-colors"
              style={{
                background: "#090e1a",
                border: "0.5px solid var(--d-border)",
                color: "var(--d-text-muted)",
              }}
              onFocus={(e) =>
                (e.target.style.borderColor = "var(--d-blue-bright)")
              }
              onBlur={(e) =>
                (e.target.style.borderColor = "var(--d-border)")
              }
            />
          </div>
        </div>
      )}

      {/* ── Username ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label
          className="text-[10px] uppercase tracking-[0.1em] font-medium"
          style={{ color: "var(--d-text-dim)" }}
          htmlFor="auth-username"
        >
          {dict.auth.username}
        </label>
        <input
          id="auth-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={dict.auth.usernamePlaceholder}
          required
          autoComplete="username"
          // Prevent spaces at input level for signup (informational only,
          // real validation happens on submit)
          className="rounded-md px-3 py-2 text-sm focus:outline-none transition-colors"
          style={{
            background: "#090e1a",
            border: "0.5px solid var(--d-border)",
            color: "var(--d-text-muted)",
          }}
          onFocus={(e) =>
            (e.target.style.borderColor = "var(--d-blue-bright)")
          }
          onBlur={(e) => (e.target.style.borderColor = "var(--d-border)")}
        />
        {/* Hint shown only in signup mode */}
        {isSignup && (
          <p
            className="text-[11px] leading-snug"
            style={{ color: "var(--d-text-dim)" }}
          >
            {dict.auth.usernameHint}
          </p>
        )}
      </div>

      {/* ── Password ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-1.5">
        <label
          className="text-[10px] uppercase tracking-[0.1em] font-medium"
          style={{ color: "var(--d-text-dim)" }}
          htmlFor="auth-password"
        >
          {dict.auth.password}
        </label>
        <div className="relative">
          <input
            id="auth-password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete={isSignup ? "new-password" : "current-password"}
            className="w-full rounded-md px-3 py-2 pr-16 text-sm focus:outline-none transition-colors"
            style={{
              background: "#090e1a",
              border: "0.5px solid var(--d-border)",
              color: "var(--d-text-muted)",
            }}
            onFocus={(e) =>
              (e.target.style.borderColor = "var(--d-blue-bright)")
            }
            onBlur={(e) =>
              (e.target.style.borderColor = "var(--d-border)")
            }
          />
          {/* Show / Hide toggle */}
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium transition-colors"
            style={{ color: "var(--d-text-dim)" }}
            onMouseEnter={(e) =>
              ((e.target as HTMLElement).style.color = "var(--d-text)")
            }
            onMouseLeave={(e) =>
              ((e.target as HTMLElement).style.color = "var(--d-text-dim)")
            }
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? dict.auth.hidePassword : dict.auth.showPassword}
          >
            {showPassword ? dict.auth.hidePassword : dict.auth.showPassword}
          </button>
        </div>
      </div>

      {/* ── Primary action button ─────────────────────────────────────────── */}
      <button
        type="submit"
        disabled={loading}
        className="mt-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-medium text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        style={{
          background: "var(--d-blue)",
          border: "0.5px solid var(--d-blue-bright)",
          color: "#e0f0ff",
        }}
      >
        {loading
          ? isSignup
            ? dict.auth.creatingAccount
            : dict.auth.signingIn
          : isSignup
          ? dict.auth.createAccountBtn
          : dict.auth.loginBtn}
      </button>

      {/* ── Mode-switch link ──────────────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => switchMode(isSignup ? "login" : "signup")}
        className="mt-1 text-[12px] transition-colors"
        style={{ color: "var(--d-text-dim)" }}
        onMouseEnter={(e) =>
          ((e.target as HTMLElement).style.color = "var(--d-text-muted)")
        }
        onMouseLeave={(e) =>
          ((e.target as HTMLElement).style.color = "var(--d-text-dim)")
        }
      >
        {isSignup ? dict.auth.switchToLogin : dict.auth.switchToSignup}
      </button>
    </form>
  );
}
