import { useLayoutEffect, useRef, type RefObject } from "react";
import { Button, IconButton } from "@/components/ui/Button";
import { DoorIcon, FlipIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";

export function ResignDialog({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="resign-title">
      <div className="p-6">
        <h2 id="resign-title" className="font-display text-title font-medium text-fg">
          Resign this game?
        </h2>
        <p className="mt-2 text-label text-fg-muted">The game ends now and your opponent wins.</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} autoFocus>
            Keep playing
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            Resign
          </Button>
        </div>
      </div>
    </Modal>
  );
}

interface DrawOfferProps {
  onAccept: () => void;
  onDecline: () => void;
  /** Receives keyboard focus if it was on one of the buttons when the offer goes away. */
  returnFocusTo: RefObject<HTMLElement | null>;
}

/** An incoming draw offer. Screen readers hear about it from PlayScreen's live region. */
export function DrawOffer({ onAccept, onDecline, returnFocusTo }: DrawOfferProps) {
  const ref = useRef<HTMLDivElement>(null);

  // A layout effect's cleanup runs while the buttons are still in the page, so focus can still be found on them.
  useLayoutEffect(() => {
    const node = ref.current;
    const target = returnFocusTo.current;
    return () => {
      if (node?.contains(document.activeElement)) target?.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Draw offer"
      className="flex animate-fade-in flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-panel border border-brass/40 bg-raised px-3 py-2"
    >
      <p className="text-label font-medium text-fg">Your opponent offers a draw</p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={onDecline}>
          Decline
        </Button>
        <Button variant="primary" size="sm" onClick={onAccept}>
          Accept
        </Button>
      </div>
    </div>
  );
}

const FlagIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M6 21V4M6 4.5h11l-2.5 4 2.5 4H6" />
  </svg>
);

interface GameControlsProps {
  layout?: "panel" | "bar";
  /** True while there is a game to resign; afterwards the way out is "Back to lobby". */
  inProgress: boolean;
  /** False while the connection is being restored: nothing can be sent. */
  canAct: boolean;
  drawOffer: "mine" | "theirs" | null;
  onFlip: () => void;
  onOfferDraw: () => void;
  onResign: () => void;
  onBackToLobby: () => void;
}

export function GameControls({
  layout = "panel",
  inProgress,
  canAct,
  drawOffer,
  onFlip,
  onOfferDraw,
  onResign,
  onBackToLobby,
}: GameControlsProps) {
  const offered = drawOffer === "mine";
  const canOffer = canAct && drawOffer === null;
  // aria-disabled instead of disabled: the button keeps keyboard focus while it changes to "Draw offered".
  const offerProps = {
    "aria-disabled": !canOffer,
    onClick: canOffer ? onOfferDraw : undefined,
  };
  const offerDimming = canOffer ? "" : offered ? "pointer-events-none" : "pointer-events-none opacity-40";

  if (layout === "bar") {
    return (
      <>
        <IconButton label="Flip board" onClick={onFlip} className="h-11 w-11">
          <FlipIcon />
        </IconButton>
        {inProgress ? (
          <>
            <IconButton
              {...offerProps}
              label={offered ? "Draw offered" : "Offer draw"}
              className={`h-11 ${offered ? "w-14" : "w-11"} ${offerDimming}`}
            >
              {offered ? (
                <span className="text-center text-caption leading-tight text-brass">Draw offered</span>
              ) : (
                <span aria-hidden className="font-display text-heading leading-none">
                  ½
                </span>
              )}
            </IconButton>
            <IconButton label="Resign" onClick={onResign} disabled={!canAct} className="h-11 w-11">
              <FlagIcon />
            </IconButton>
          </>
        ) : (
          <IconButton label="Back to lobby" onClick={onBackToLobby} className="h-11 w-11">
            <DoorIcon />
          </IconButton>
        )}
      </>
    );
  }

  return (
    <div className="flex items-center gap-1">
      {inProgress ? (
        <>
          <IconButton label="Flip board" onClick={onFlip}>
            <FlipIcon />
          </IconButton>
          <Button {...offerProps} variant="secondary" size="sm" className={`ml-auto ${offerDimming}`}>
            {offered ? "Draw offered" : "Offer draw"}
          </Button>
          <Button variant="ghost" size="sm" icon={<FlagIcon size={16} />} onClick={onResign} disabled={!canAct}>
            Resign
          </Button>
        </>
      ) : (
        <>
          <Button variant="secondary" size="sm" icon={<FlipIcon width={16} height={16} />} onClick={onFlip}>
            Flip board
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<DoorIcon width={16} height={16} />}
            onClick={onBackToLobby}
            className="ml-auto"
          >
            Back to lobby
          </Button>
        </>
      )}
    </div>
  );
}
