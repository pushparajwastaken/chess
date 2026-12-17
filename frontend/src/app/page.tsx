import { ChessBoard } from "@/components/chess/ChessBoard";
import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { TIME_CONTROL } from "@/lib/gameClock";

// Paul Morphy vs. Duke Karl of Brunswick & Count Isouard, Paris 1858 — after 17. Rd8#.
const OPERA_GAME_FINAL = "1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17";

const POINTS = [
  { n: "01", title: "No sign-up", body: "Open the page, press Play. That's the whole onboarding." },
  { n: "02", title: "Real time", body: "Moves travel over a live connection the moment you make them." },
  { n: "03", title: "Server-verified", body: "Every move is checked by the server before it reaches your opponent." },
];

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-[var(--header-h)] w-full max-w-6xl shrink-0 items-center justify-between px-4 sm:px-6">
        <Logo />
        <ButtonLink href="/play" variant="secondary" size="sm">
          Play
        </ButtonLink>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-6">
        <section className="grid flex-1 items-center gap-10 py-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:py-16">
          <div className="animate-rise-in">
            <p className="text-caption font-medium uppercase tracking-[0.18em] text-brass">
              Online chess · No account needed
            </p>
            <h1 className="mt-5 font-display text-[2.5rem] font-medium leading-[1.04] tracking-[-0.02em] text-fg sm:text-display-xl lg:text-[3.6rem]">
              Play beautiful chess,
              <br />
              <em className="font-normal text-fg-muted">instantly.</em>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-fg-muted">
              Press Play and you&apos;re paired with the next person looking for a game. A calm board, clear
              feedback, nothing in your way.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <ButtonLink href="/play" variant="primary" size="lg" className="min-w-44">
                Play now
              </ButtonLink>
              <span className="text-caption text-fg-subtle">Casual · {TIME_CONTROL} · Anonymous</span>
            </div>
            <p className="mt-8 max-w-md border-l-2 border-line-strong pl-4 text-label text-fg-muted">
              Playing a friend? Press Play now, choose Invite a friend, and send them the link.
            </p>
          </div>

          <figure className="mx-auto w-full max-w-[min(100%,520px)] animate-fade-in lg:max-w-none">
            <ChessBoard
              fen={OPERA_GAME_FINAL}
              orientation="w"
              lastMove={{ from: "d1", to: "d8" }}
              checkSquare="e8"
              label="Final position of Morphy's Opera Game, 1858: the white rook on d8 delivers checkmate."
            />
            <figcaption className="mt-4 flex items-baseline justify-between gap-4 text-caption text-fg-subtle">
              <span>
                <span className="text-fg-muted">Morphy — Opera Game</span>, Paris 1858
              </span>
              <span className="font-mono tabular text-fg-muted">17. Rd8#</span>
            </figcaption>
          </figure>
        </section>

        <section
          aria-label="Why Nocturne"
          className="grid gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-3"
        >
          {POINTS.map((p) => (
            <div key={p.n} className="bg-surface p-6">
              <p className="font-mono text-caption text-brass tabular">{p.n}</p>
              <h2 className="mt-3 font-display text-heading font-medium text-fg">{p.title}</h2>
              <p className="mt-1.5 text-label text-fg-muted">{p.body}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="mx-auto mt-12 w-full max-w-6xl border-t border-line px-4 py-6 text-caption text-fg-subtle sm:px-6">
        Nocturne — a quiet place to play chess.
      </footer>
    </div>
  );
}
