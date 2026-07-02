"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

export function LoginForm({
  lang,
  dict,
}: {
  lang: string;
  dict: any; // Ideally we'd type this properly
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: `${username.trim()}@roboreach.internal`,
        password,
      });

      if (error) {
        throw error;
      }

      router.push(`/${lang}/home`);
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleLogin} className="flex flex-col gap-4">
      {error && (
        <div className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label className="text-[10px] text-d-text-dim uppercase tracking-[0.1em] font-medium" htmlFor="username">
          Username
        </label>
        <input
          id="username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="e.g. u172345"
          className="bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text-muted focus:outline-none focus:border-d-blue-bright focus:text-d-text"
          required
        />
      </div>

      <div className="flex flex-col gap-1.5 relative">
        <label className="text-[10px] text-d-text-dim uppercase tracking-[0.1em] font-medium" htmlFor="password">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text-muted focus:outline-none focus:border-d-blue-bright focus:text-d-text"
            required
          />
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-d-text-dim hover:text-d-text"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="mt-4 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-d-blue border border-d-blue-bright text-[#e0f0ff] font-medium text-sm hover:bg-[#182a42] hover:text-d-text transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? "Signing in..." : dict.common.login}
      </button>
    </form>
  );
}
