import Link from "next/link";

/** Wordmark: brass lozenge + serif "Nocturne". */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-2.5 rounded-control py-1 pr-2 text-fg"
      aria-label="Nocturne — home"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4 text-brass transition-transform duration-300 group-hover:rotate-45" aria-hidden>
        <rect x="4" y="4" width="12" height="12" rx="1.5" transform="rotate(45 10 10)" fill="currentColor" />
        <rect x="7.4" y="7.4" width="5.2" height="5.2" rx="0.8" transform="rotate(45 10 10)" fill="var(--color-canvas)" />
      </svg>
      <span className="font-display text-[1.2rem] font-medium tracking-[-0.01em]">Nocturne</span>
    </Link>
  );
}
