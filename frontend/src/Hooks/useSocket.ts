"use client";

import { useEffect, useState } from "react";

const url = process.env.NEXT_PUBLIC_WS_URL;

export const useSocket = () => {
  const [socket, setSocket] = useState<WebSocket | null>(null);

  useEffect(() => {
    if (!url) {
      throw new Error("NEXT_PUBLIC_WS_URL is not defined");
    }

    const ws = new WebSocket(url);
    ws.onopen = () => {
      setSocket(ws);
    };
    ws.onclose = () => {
      setSocket(null);
    };
    return () => {
      ws.close();
    };
  }, []);

  return socket;
};
