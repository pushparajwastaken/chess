# 03 — UI/UX Redesign

## 0. Audit of the current UI (evidence)

| Screen | Current state | Main problems |
|---|---|---|
| Landing `/` (`app/page.tsx`) | 1.47 MB board photo + headline "Play chess online on the #3 Site!" + blue button | Template look, no value proposition, heavy image, grid typo `gird-cols-1`, metadata "Create Next App" |
| Game `/Game` (`app/Game/page.tsx`, `ChessBoard.tsx`) | 256 px green board (32 px squares) + one "Play" button | Board too small, not flipped for Black, no feedback, no players/clock/moves, `Connecting....` text as the only state |
| Everything else | Does not exist | — |

Global: Arial overrides the loaded Geist font (`globals.css:25`); colours are hard-coded Tailwind palette values; no focus styles; no keyboard support; no mobile consideration.

There is effectively nothing to preserve visually, so this redesign defines the visual system from scratch while keeping the stack (Next.js + Tailwind 4).

---

## 1. Design language — working name **"Nocturne"**

**Idea:** a quiet, nocturnal study room. Deep graphite surfaces, warm ivory text, and one restrained **brass** accent used only for intent: your turn, primary action, selection. The board is the only large area of colour. Everything else recedes.

Principles
1. **The board is the hero.** It is the largest, brightest, most saturated element on every game screen. Chrome is low-contrast.
2. **One accent, used sparingly.** Brass marks "you / now / act". If two things are brass, one of them is wrong.
3. **State is always legible.** Whose turn, time left, connection and result are readable at a glance from 2 m away.
4. **Motion explains, never decorates.** Every animation answers "what just changed?"
5. **Numbers are tabular.** Clocks, ratings and move numbers never jitter.

Differentiation from incumbents: Chess.com uses green boards, bright green CTAs and dense chrome; Lichess uses brown boards, a utilitarian grey UI and no brand accent. Nocturne uses a **slate-sage board**, a warm-dark UI, a **serif display face** and a single metallic accent. That is recognisable without borrowing either.

## 2. Typography

| Role | Face | Use |
|---|---|---|
| Display | **Fraunces** (variable, opsz) via `next/font/google` | Landing headline, game-over title, page titles. Weight 500–600, slight optical size, never for body text |
| UI / body | **Geist Sans** (already loaded in `layout.tsx`) | All UI text. Remove the `Arial` override in `globals.css:25` |
| Numeric / notation | **Geist Mono** (already loaded) with `font-variant-numeric: tabular-nums` | Clocks, move list, ratings, FEN/PGN |

Type scale (rem, 1.250 ratio, 16 px base):

| Token | Size / line height | Use |
|---|---|---|
| `display-xl` | 3.05 / 1.05 | Landing hero |
| `display-lg` | 2.44 / 1.1 | Game-over result |
| `title` | 1.56 / 1.2 | Page titles |
| `heading` | 1.25 / 1.3 | Panel titles |
| `body` | 1.0 / 1.5 | Default |
| `label` | 0.875 / 1.4, weight 500, letter-spacing 0.01em | Buttons, tabs |
| `caption` | 0.75 / 1.4 | Metadata, timestamps |
| `clock` | 1.75 (desktop) / 1.5 (mobile), Geist Mono 500 | Clocks |

## 3. Colour system

UI tokens (dark theme is primary; a light theme can follow later using the same token names).

| Token | Hex | Use |
|---|---|---|
| `bg-0` | `#0E0F11` | App background |
| `bg-1` | `#15171A` | Panels / cards |
| `bg-2` | `#1C1F23` | Raised: inputs, active tab, menus |
| `bg-3` | `#252930` | Hover on `bg-2` |
| `line` | `#2A2E35` | 1 px borders, dividers |
| `line-strong` | `#3A3F48` | Focused input border |
| `text-1` | `#ECEAE4` | Primary text (warm ivory) |
| `text-2` | `#A9ADB4` | Secondary text (≥ 4.5:1 on `bg-1`) |
| `text-3` | `#6E737B` | Disabled / tertiary, never for essential info |
| `accent` | `#C9A25E` | Brass — primary CTA, your-turn clock, selection |
| `accent-hover` | `#D8B574` | |
| `accent-ink` | `#1A1408` | Text on brass |
| `success` | `#6FAF8C` | Win, connected |
| `danger` | `#D9675B` | Loss, check, low time, disconnected |
| `warning` | `#D9A441` | Reconnecting, draw offered |
| `focus` | `#8AB4F8` | Focus ring (2 px, offset 2 px) — distinct from accent on purpose |

Board themes (CSS variables, swappable in Settings):

| Theme | Light square | Dark square | Notes |
|---|---|---|---|
| **Slate (default)** | `#D8D3C4` | `#7A8C84` | Desaturated sage; pieces read clearly; distinct from green/brown incumbents |
| Walnut | `#E3CFAE` | `#9A6B4A` | Warm classic |
| Ink (high contrast) | `#E8E8E8` | `#4A5160` | Accessibility / bright rooms |

Board overlays (all themes):
- Last move: `accent` at 32 % opacity on from/to squares.
- Selected piece: `accent` at 50 %.
- Legal move: dot of `#0E0F11` at 25 %, 28 % of the square diameter; capture target = ring of the same colour.
- Check: radial gradient `danger` → transparent on the king's square.
- Premove (later): `focus` at 35 %.

Spacing: 4 px base (`1 = 4px`): 4, 8, 12, 16, 24, 32, 48, 64. Radius: 6 (controls), 10 (panels), 14 (modals); **board corners 4 px**. Shadows: only on overlays (`0 12px 32px rgb(0 0 0 / .45)`). Panels use borders, not shadows. No gradients except the check glow and an optional subtle vignette on the landing hero. No glassmorphism.

Implement as Tailwind 4 `@theme` tokens in `frontend/src/app/globals.css`, replacing the current two variables.

## 4. Iconography and assets

- Icons: **Lucide** (`lucide-react`, ISC licence), 1.5 px stroke, 16/20 px. One icon family only.
- Pieces: replace the 12 raster PNGs with an **SVG piece set** (crisp at any size). Use an openly licensed set whose licence is compatible with this repo's eventual licence (verify before adding; the repo currently has no LICENSE file), or commission one set later as a brand asset.
- Remove `chessboard.png` (1.47 MB) and the unused template SVGs (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`). Replace the hero with a live, CSS-rendered board showing a famous final position (0 KB of images, on-brand).
- Favicon + OG image in the brand style.

## 5. Component system

Built in `frontend/src/components/ui/` (rename `Components/` → `components/`), all token-driven:

| Component | Notes |
|---|---|
| `Button` | variants `primary` (brass), `secondary` (bg-2 + line), `ghost`, `danger`; sizes sm/md/lg; loading state with inline spinner; 150 ms colour transition; pressed = translateY(1px) |
| `IconButton` | 36 px hit area minimum (44 px on touch) + tooltip |
| `Panel` | bg-1, 1 px line, radius 10 |
| `Segmented` | time-control picker (1+0, 3+2, 10+0, …) |
| `Dialog` | game-over, promotion, confirm resign; focus-trapped, Esc to close |
| `Toast` | transient events ("Draw offer declined") |
| `Tooltip`, `Kbd`, `Skeleton`, `Avatar` (initial-based until uploads exist), `Badge` |

Chess-specific in `frontend/src/components/chess/`:

| Component | Responsibility |
|---|---|
| `Board` | Renders squares + pieces from FEN, orientation, highlights; emits `onMove(from,to,promotion?)`. No socket knowledge |
| `PromotionPicker` | 4 pieces in a column over the target file |
| `PlayerStrip` | avatar, name, rating, captured material (+N), connection dot, clock |
| `Clock` | mm:ss (tenths under 10 s); brass when active, red under 20 s |
| `MoveList` | SAN pairs, current move highlighted, click to preview, auto-scroll |
| `GameControls` | resign, offer draw, abort (first 2 plies), flip board, settings |
| `ConnectionBadge` | connected / reconnecting / offline |
| `GameResultDialog` | result, reason, rating change (later), Rematch / New game / Analyse |

## 6. Page-by-page

Only pages that add real function are proposed. "Phase" refers to [05-implementation-roadmap.md](05-implementation-roadmap.md).

1. **Landing `/`** (Phase 1). Hero: serif headline ("Play beautiful chess, instantly."), one-line subhead, primary CTA **Play now** (→ quick pairing), secondary **Play a friend** (→ create private game). Right side: live CSS board. Below: three short value points (no account needed · real-time · free analysis later). No carousel, no stock photos. LCP < 1.5 s.
2. **Login / registration** (Phase 3, deferred). Not needed while play is anonymous. When added: one centred panel, email magic link or OAuth, "continue as guest" always visible.
3. **Dashboard** — merge into **Play / Lobby** (Phase 1–2). For a product without accounts, a separate dashboard adds nothing. The lobby shows time-control tiles (Bullet 1+0, Blitz 3+2, Rapid 10+0), "Play a friend", and (later) recent games.
4. **Play / lobby** (Phase 1–2). Selecting a tile → **Searching** state in place: pulsing tile, elapsed timer, Cancel. On match → 600 ms transition into the game route `/game/[id]`.
5. **Active game `/game/[id]`** (Phase 1–2). See §7.
6. **Game-over** (Phase 2). Dialog over the board (the board stays visible): title in Fraunces ("You won" / "Draw" / "You lost"), reason ("by checkmate", "on time", "by resignation", "stalemate", "by agreement"), buttons Rematch (primary) · New game · Download PGN · (later) Analyse. Dismissible to view the final position.
7. **Player profile** (Phase 3, requires accounts). Header (name, rating, joined), stat tiles (games, W/D/L bar), rating chart, recent games.
8. **Match history** (Phase 3). Table: result chip, opponent, time control, moves, date; row → replay/analysis.
9. **Settings** (Phase 3, but board theme + sound toggle in Phase 2 via localStorage). Board theme, piece set, sound, move confirmation off/on, animation speed, show coordinates, reduced motion (also honours OS setting).
10. **Analysis `/analysis/[id]`** (Phase 4). Board + eval bar + move list with annotations (?!, ?, ??) + engine lines; Stockfish WASM in a Web Worker.
11. **Mobile** — designed as a first-class layout for the game screen (§7.3), not a squeezed desktop.

## 7. The chess game screen

### 7.1 Desktop (≥ 1200 px)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◆ Nocturne                                         ● Connected      ⚙        │  48 px top bar
├──────────────────────────────────────────────────────┬───────────────────────┤
│  ┌─────────────────────────────────────────────┐     │ ⏱ Blitz 3+2 · Rated?  │
│  │ (A) Opponent   1500   ♟♟♞ +2      ● 2:41.3  │     │───────────────────────│
│  ├─────────────────────────────────────────────┤     │  1. e4      e5        │
│  │                                             │     │  2. Nf3     Nc6       │
│  │                                             │     │  3. Bb5     a6        │
│  │                 BOARD                       │     │  4. Ba4  ▸  Nf6       │
│  │   size = min(100vh − 176px, 100vw − 420px)  │     │                       │
│  │                                             │     │                       │
│  │                                             │     │───────────────────────│
│  ├─────────────────────────────────────────────┤     │ |◀  ◀  ▶  ▶|   ⇅ flip │
│  │ (Y) You        1500   ♝      ▶ 2:58.0 brass │     │ ½ Draw   ⚑ Resign     │
│  └─────────────────────────────────────────────┘     │                       │
└──────────────────────────────────────────────────────┴───────────────────────┘
```

- Board column takes all height not used by the two player strips (56 px each) and top bar. Side panel fixed at 340 px.
- Player strips sit directly above/below the board, same width, so each clock is next to its player. Opponent is always on top.
- Your clock turns brass when it is your turn; the opponent's active clock uses `text-1` with a subtle pulse on its dot only.

### 7.2 Tablet (768–1199 px)
Board full width of the left column up to 640 px; the side panel collapses below the board into **tabs**: Moves · Game. Player strips stay attached to the board.

### 7.3 Mobile (< 768 px), portrait

```
┌──────────────────────────┐
│ Opponent 1500   ● 2:41   │  compact strip (44 px)
├──────────────────────────┤
│                          │
│      BOARD (100vw)       │  edge-to-edge, no side margins
│                          │
├──────────────────────────┤
│ You 1500       ▶ 2:58    │
├──────────────────────────┤
│ 1.e4 e5 2.Nf3 Nc6 3.Bb5▸ │  horizontal scrolling move strip
├──────────────────────────┤
│  ◀   ▶   ½   ⚑   ⋯       │  bottom action bar, 56 px, thumb reach
└──────────────────────────┘
```

- `100dvh` layout so mobile browser bars don't hide controls; safe-area insets respected.
- Resign/draw require a confirm tap (inline two-step button, not a modal) to prevent misclicks.
- Touch: drag with a 4 px slop threshold; tapped piece lifts 1.15× and shows a ghost above the finger.

### 7.4 Board details
- Coordinates inside the edge squares (file letters bottom-right, ranks top-left) in the opposite square colour at 70 % opacity. Toggleable.
- Orientation follows your colour; "flip" button for manual flip.
- Square size = board size / 8, rounded to whole pixels to avoid sub-pixel seams.

## 8. Interactions and micro-interactions

| Interaction | Specification | Purpose |
|---|---|---|
| Click-to-move | Click own piece → selected + legal dots. Click another own piece → reselect. Click empty/illegal → deselect. Click legal target → move | Predictable |
| Drag-and-drop | Pointer Events (mouse + touch + pen). Piece follows pointer centred; origin square keeps a 30 % ghost; hovered legal target gets an inset ring. Drop off-board or illegal → piece returns (120 ms) | Speed for experienced players |
| Optimistic move | Apply the move locally immediately (client chess.js) and mark it pending; if the server rejects or sends a different state, snap back to server FEN with a 150 ms shake on the origin square | Zero perceived latency |
| Move animation | Opponent moves slide 160 ms `cubic-bezier(.2,.8,.2,1)`; your own drag-drops don't animate (already there). Captures: captured piece fades 100 ms | Shows what changed |
| Illegal move | Short horizontal shake (3 × 4 px, 180 ms) of the piece + "Illegal move" only if the user dropped on a non-legal square on purpose (not on deselect) | Feedback without nagging |
| Check | King square red glow (fades in 150 ms) + check sound | Unmissable |
| Promotion | Picker appears over the promotion file with Q R B N (Q focused); Esc / outside click cancels and returns the pawn | Required rule |
| Game start | Lobby tile → board fades in (200 ms), pieces already in place; "You play White/Black" toast for 2 s; start sound | Orientation |
| Clocks | Only the active clock updates; tenths shown under 10 s; < 20 s turns `danger`; single soft tick sound under 10 s (optional setting) | Time pressure without anxiety theatre |
| Connection | `ConnectionBadge` in top bar: green dot; amber "Reconnecting…" with spinner after 1 s offline; red "Offline" after 10 s. Opponent strip shows "Disconnected — 0:27 to return" countdown | Trust |
| Loading | Skeleton board (squares only, no pieces) while connecting; never the text `Connecting....` | Perceived speed |
| Buttons | hover: bg one step lighter, 150 ms; active: 1 px press; focus-visible: 2 px `focus` ring; disabled: 40 % opacity + no hover | Consistency |
| Sounds | Move, capture, check, castle, game start/end, low time. Off/on in settings; respect page visibility | Feel |
| Reduced motion | `prefers-reduced-motion` → no slide/shake; instant state changes | Accessibility |

**Accessibility baseline:** board as `role="grid"` with each square a `gridcell` labelled "e4, white knight"; arrow keys move focus, Enter/Space selects and moves; move announcements via an `aria-live="polite"` region ("Black played knight to f6, check"); WCAG AA contrast for all text; hit targets ≥ 44 px on touch.

## 9. Rationale and references

- **Board-first hierarchy** and **attached player strips** are shared by every serious chess UI because they reduce eye travel between board and clock. They are a functional convention, not a stylistic copy.
- **Dark default:** long sessions and the board as the only bright area.
- **Serif display + neutral sans** gives a "considered, classic" tone suited to chess without retro kitsch.
- **Brass accent** is warm against the sage board and distinct from both competitors' brand colours.
- **Custom board component** instead of a third-party board: the current board is already custom; requirements (pointer drag, highlights, animation, a11y grid) are roughly 300–400 lines; full control over identity; avoids licence questions (e.g. Lichess's `chessground` is GPL-3.0). If drag/animation cost overruns during Phase 2, spike `react-chessboard` (MIT) as a fallback.
