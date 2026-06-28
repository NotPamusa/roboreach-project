/**
 * components/navbar-item.tsx
 *
 * Client sub-component for a single navbar link.
 * Needs to be a Client Component because it uses `usePathname()`
 * to apply the active-state bottom border without a full page reload.
 */

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItemProps {
  href: string;
  label: string;
}

export default function NavItem({ href, label }: NavItemProps) {
  const pathname = usePathname();

  /*
   * A nav item is "active" when the current path starts with its href.
   * This means `/ca/home` is active when on any sub-page of home.
   * We strip the trailing slash before comparing to be safe.
   */
  const isActive = pathname === href || pathname.startsWith(href + "/");

  return (
    <Link
      href={href}
      role="listitem"
      className="flex items-center h-[44px] px-3 text-[12px] transition-colors"
      style={{
        /* Active: ocean-blue text + 2px bottom border; inactive: muted text */
        color: isActive ? "var(--d-blue-bright)" : "var(--d-text-muted)",
        borderBottom: isActive
          ? "2px solid var(--d-blue-bright)"
          : "2px solid transparent",
      }}
      aria-current={isActive ? "page" : undefined}
    >
      {label}
    </Link>
  );
}
