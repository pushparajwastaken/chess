"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { initialGameState } from "./gameModel";
import { createGameSession, type SessionSnapshot } from "./gameSession";
import { resumeStage, type SessionNotice } from "./sessionLogic";

export type { SessionNotice } from "./sessionLogic";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL;
const URL = typeof WS_URL === "string" && /^wss?:\/\/.+/.test(WS_URL) ? WS_URL : null;

const SERVER_SNAPSHOT: SessionSnapshot = {
  state: initialGameState,
  connection: URL === null ? "unconfigured" : "connecting",
};

/** React binding for gameSession, which holds all the behaviour. */
export function useGameSession(onNotice: (notice: SessionNotice) => void) {
  const [session] = useState(() => createGameSession({ url: URL }));
  const { state, connection } = useSyncExternalStore(session.subscribe, session.getSnapshot, () => SERVER_SNAPSHOT);

  useEffect(() => session.setNoticeHandler(onNotice), [session, onNotice]);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") session.checkConnection();
    };
    session.start();
    window.addEventListener("online", session.checkConnection);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("online", session.checkConnection);
      document.removeEventListener("visibilitychange", check);
      session.stop();
    };
  }, [session]);

  return { ...session, state, connection, resumeStage: resumeStage(state, connection) };
}
