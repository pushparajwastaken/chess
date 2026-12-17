"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/LoadingState";
import { useToast } from "@/components/ui/Toast";
import type { Invite } from "@/lib/gameModel";
import { inviteUrl } from "@/lib/inviteLink";

/** Waiting for a friend: the host has a link to send, a guest has only to wait. */
export function InvitePanel({ invite, onCancel }: { invite: Invite; onCancel: () => void }) {
  const { host, code } = invite;
  return (
    <div className="animate-fade-in space-y-6">
      <div className="space-y-1.5">
        <p className="text-caption font-medium uppercase tracking-[0.14em] text-brass">Private game</p>
        <div aria-live="polite">
          <h2 className="font-display text-title font-medium text-fg">Waiting for your friend…</h2>
        </div>
        <p className="text-label text-fg-muted">
          {host
            ? "Send them this link. The game starts as soon as they open it and press Join, so keep an eye on this page."
            : "They're not on the page right now. The game starts as soon as they come back."}
        </p>
      </div>

      {host &&
        (code ? (
          <ShareLink url={inviteUrl(window.location.origin, code)} />
        ) : (
          <p className="flex items-center gap-2 text-label text-fg-muted">
            <Spinner className="h-4 w-4 text-brass" /> Creating your link…
          </p>
        ))}

      <Button variant="secondary" size="lg" className="w-full" onClick={onCancel}>
        {host ? "Cancel invite" : "Stop waiting"}
      </Button>
    </div>
  );
}

function ShareLink({ url }: { url: string }) {
  const { toast } = useToast();
  const field = useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied.", "success");
    } catch {
      // Blocked, or not a secure page. Leave the link selected for a manual copy.
      field.current?.select();
      toast("Couldn't copy the link. It's selected, so you can copy it yourself.", "warning");
    }
  }

  return (
    <div className="space-y-3">
      <input
        ref={field}
        readOnly
        value={url}
        aria-label="Invite link"
        onFocus={(e) => e.target.select()}
        className="h-11 w-full rounded-control border border-line bg-canvas px-3 font-mono text-caption text-fg"
      />
      <div className="flex gap-2">
        <Button variant="primary" className="flex-1" onClick={copy}>
          Copy link
        </Button>
        {"share" in navigator && (
          <Button
            variant="secondary"
            className="flex-1"
            // Closing the share sheet rejects, and needs no message.
            onClick={() => navigator.share({ title: "Play chess with me", url }).catch(() => {})}
          >
            Share…
          </Button>
        )}
      </div>
      <p className="text-caption text-fg-subtle">
        The link works for one game. If you lose your connection, it stays open for 30 minutes.
      </p>
    </div>
  );
}
