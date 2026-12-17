"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-[var(--header-h)] items-center px-4 sm:px-6">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="font-mono text-caption text-brass tabular">Error</p>
        <h1 className="mt-3 font-display text-display-lg font-medium text-fg">Something went wrong.</h1>
        <p className="mt-3 max-w-sm text-label text-fg-muted">This page hit an unexpected problem. Trying again may fix it.</p>
        <div className="mt-8 flex gap-3">
          <Button variant="primary" onClick={() => retry()}>
            Try again
          </Button>
          <ButtonLink href="/" variant="ghost">
            Home
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}
