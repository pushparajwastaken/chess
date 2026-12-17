import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-[var(--header-h)] items-center px-4 sm:px-6">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="font-mono text-caption text-brass tabular">404</p>
        <h1 className="mt-3 font-display text-display-lg font-medium text-fg">This square is empty.</h1>
        <p className="mt-3 max-w-sm text-label text-fg-muted">The page you were looking for doesn&apos;t exist.</p>
        <div className="mt-8 flex gap-3">
          <ButtonLink href="/play" variant="primary">
            Play a game
          </ButtonLink>
          <ButtonLink href="/" variant="ghost">
            Home
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}
