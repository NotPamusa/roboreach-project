/**
 * components/footer.tsx
 *
 * Simple footer showing project/university branding.
 * Aligns with the Deep-sea instrument layout style.
 */

interface FooterProps {
  dict: {
    footer: {
      branding: string;
      copyright: string;
    };
  };
}

export default function Footer({ dict }: FooterProps) {
  return (
    <footer
      className="relative z-10 flex items-center justify-between h-[40px] px-6 shrink-0 text-[10px] font-medium tracking-[0.05em]"
      style={{
        background: "var(--d-surface)",
        borderTop: "0.5px solid var(--d-border)",
        color: "var(--d-text-dim)",
      }}
    >
      <div>{dict.footer.branding}</div>
      <div>{dict.footer.copyright}</div>
    </footer>
  );
}
