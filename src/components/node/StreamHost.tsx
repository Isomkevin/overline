"use client";
/**
 * In /play when an Overline Node opened it to stream (`?streamhost=`): starts the stream's host (lib/node/stream-host.ts).
 * Anywhere else it does nothing and loads nothing.
 */
import { useEffect } from "react";

export function StreamHost() {
  useEffect(() => {
    if (!/[?&]streamhost=/.test(location.search)) return;
    let pc: RTCPeerConnection | null = null;
    void import("@/lib/node/stream-host").then(async ({ startStreamHost, streamHostParams }) => {
      const p = streamHostParams();
      if (!p) return;
      try {
        pc = await startStreamHost(p);
        console.info("[stream] the player is connected");
      } catch (e) {
        console.error("[stream] could not start", e);
      }
    });
    return () => pc?.close();
  }, []);
  return null;
}
