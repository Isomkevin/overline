"use client";

/**
 * Settings > Display > Graphics > Render node: Overline Node (overline-node/, lib/node/node-client.ts), a machine with a
 * GPU paired with a code. It speaks the booth's voices, bakes the race's light, captures the garage's own light, and can
 * stream a race. Overline's own card: English in every language for now (REBRANDING.md).
 */
import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { withBasePath } from "@/lib/base-path";
import {
  checkNode,
  DEFAULT_NODE_URL,
  forgetNode,
  nodeStatus,
  onNodeChange,
  pairNode,
} from "@/lib/node/node-client";
import { useSettingsEnv } from "./env";
import { SettingsCard } from "./fields";

const STATE = {
  off: "Not paired",
  checking: "Checking…",
  ready: "Ready",
  unreachable: "Not reached: is the node running, and on this network?",
  unpaired: "The node no longer knows this game: pair again with its code",
} as const;

export function RenderNodeCard() {
  const env = useSettingsEnv();
  const [st, setSt] = useState(() =>
    typeof window === "undefined"
      ? { state: "off" as const, capabilities: null, connection: null }
      : nodeStatus(),
  );
  const [url, setUrl] = useState(() => st.connection?.url ?? DEFAULT_NODE_URL);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const off = onNodeChange(() => setSt(nodeStatus()));
    void checkNode(true);
    return () => {
      off();
    };
  }, []);
  const c = st.capabilities;
  const field =
    "rounded border border-white/15 bg-black/30 px-2 py-1.5 text-sm text-white outline-none focus:border-lc-volt";
  const pair = async () => {
    setBusy("Pairing…");
    setNote(null);
    try {
      const caps = await pairNode(url, code);
      setCode("");
      setNote(`Paired with ${caps.name}.`);
    } catch (e) {
      setNote(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };
  const prevoice = async () => {
    setBusy("Making the booth's lines on the node: 0%");
    setNote(null);
    try {
      const { prevoiceBooth } = await import("@/lib/node/booth-prevoice");
      const r = await prevoiceBooth(env.settings.audio.commentary.voice, (p) =>
        setBusy(
          `Making the booth's lines on the node: ${Math.round(p * 100)}%`,
        ),
      );
      setNote(
        r.added
          ? `${r.added} of the booth's ${r.total} fixed lines are now kept on this computer in the natural voice.`
          : `All ${r.total} of the booth's fixed lines were already kept here.`,
      );
    } catch (e) {
      setNote(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };
  const does = c
    ? [
        c.voice &&
          `the booth's voices (Kokoro on ${c.voice.device === "cpu" ? "its processor" : "its GPU"})`,
        c.kinds.includes("bake.probes") && "the race's lighting bake",
        c.kinds.includes("bake.environment") && "the garage's own light",
        c.kinds.includes("forge.image") && `images (${c.image?.model})`,
        c.stream && "streaming a race",
      ].filter(Boolean)
    : [];
  return (
    <SettingsCard
      title="Render node"
      description="Lend the game a stronger machine: run Overline Node on a computer with a graphics card (yours, or a rented one) and pair it here. It makes the commentary's natural voices, bakes each circuit's light and keeps it, lights the garage with its own reflections, and can stream a race to this screen. It never changes a race's result."
    >
      <div className="flex flex-col gap-3 px-4 py-3 text-sm text-lc-chalk">
        <p className="m-0 text-white/70">
          On the machine with the GPU, from the game&apos;s folder:{" "}
          <code>npm run node</code>. It prints a six-digit code. Enter its
          address and that code here.
        </p>
        {st.state === "off" || st.state === "unpaired" ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={field + " w-64"}
              value={url}
              aria-label="Node address"
              spellCheck={false}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              className={field + " w-28 tracking-widest"}
              value={code}
              inputMode="numeric"
              maxLength={6}
              placeholder="Code"
              aria-label="Pairing code"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) =>
                e.key === "Enter" && code.length === 6 && void pair()
              }
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={code.length !== 6 || !!busy}
              onClick={() => void pair()}
            >
              Pair
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                st.state === "ready" ? "text-lc-volt" : "text-white/60"
              }
              aria-live="polite"
            >
              {STATE[st.state]}
              {st.connection
                ? `: ${st.connection.name} at ${st.connection.url}`
                : ""}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={!!busy}
              onClick={() => void checkNode(true)}
            >
              Check
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!!busy}
              onClick={() => forgetNode()}
            >
              Forget
            </Button>
          </div>
        )}
        {st.state === "ready" && c && (
          <>
            <p className="m-0 text-white/60">
              {c.gpu
                ? `GPU: ${c.gpu.name}. `
                : "No GPU found on the node: it works on its processor. "}
              {does.length
                ? `Does ${does.join(", ")}.`
                : "It offers nothing this game uses."}
              {c.queue
                ? ` ${c.queue} job${c.queue === 1 ? "" : "s"} waiting.`
                : ""}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {c.kinds.includes("voice.batch") && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!busy}
                  onClick={() => void prevoice()}
                >
                  Make the booth&apos;s lines ahead
                </Button>
              )}
              {c.stream && (
                <a
                  className="rounded border border-white/15 px-2 py-1 text-white/80 hover:border-lc-volt"
                  href={withBasePath("/stream")}
                >
                  Stream a race from the node
                </a>
              )}
            </div>
          </>
        )}
        {(busy || note) && (
          <p className="m-0 text-white/60" aria-live="polite">
            {busy ?? note}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}
