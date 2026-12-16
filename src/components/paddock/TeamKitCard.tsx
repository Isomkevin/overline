"use client";
/**
 * The team's kit: what the pit crew wears and how the garage looks, in the Paddock and in a race's pit lane. Pick one
 * of the game's kits, a package's (the Mods panel or the marketplace), or make one; a kit made here leaves as a package
 * (a .zip with its mod.json) to share, or goes to the marketplace for review.
 */
import { useEffect, useMemo, useState } from "react";
import { Button, Card, Segmented, TextField } from "@/components/ui";
import { Badge } from "@/components/ui/Badge";
import {
  allKits,
  chooseKit,
  chosenKitId,
  importedKits,
  kitFromColour,
  kitPackManifest,
  onKitsChange,
  removeImportedPackage,
  removeMyKit,
  saveMyKit,
  type KitColours,
  type TeamKit,
} from "@/lib/mods/team-kit";
import { zipStored } from "@/lib/mods/zip-writer";
import { describePackage, zipSource } from "@/lib/mods/mod-store";
import { modDefinitions } from "@/lib/mods/mod-content";
import { publishPackage } from "@/lib/commerce/commerce";
import { servicesConnection } from "@/lib/services/overline-services";

export interface TeamKitCardProps {
  teamColour: string;
  teamName: string;
}

/** A crew member and a slice of the garage wall in a kit's colours: the picker's swatch */
export function KitPreview({ kit, size = 64 }: { kit: KitColours; size?: number }) {
  const floor = kit.floor === "dark" ? "#3a3d43" : "#a9adb3";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0 rounded-md">
      <rect width="64" height="64" fill="#26292f" />
      <rect y="22" width="64" height="30" fill={kit.primary} />
      <rect y="21" width="64" height="1.5" fill="#ffffff" opacity="0.85" />
      <rect y="52" width="64" height="12" fill={floor} />
      <rect x="6" y="54" width="20" height="2" fill={kit.accent} />
      <ellipse cx="50" cy="56" rx="9" ry="4" fill={kit.blanket} />
      {/* the figure: helmet, torso with side panels and a stripe, legs */}
      <circle cx="32" cy="15" r="6.2" fill={kit.helmet} stroke="#0b0d11" strokeWidth="0.8" />
      <rect x="27" y="14.5" width="10" height="2.6" rx="1.2" fill="#0a0c10" />
      <path d="M24 23 Q32 20 40 23 L39 41 L25 41 Z" fill={kit.primary} stroke="#0b0d11" strokeWidth="0.8" />
      <path d="M24 23 L27 23 L27.5 41 L25 41 Z M40 23 L37 23 L36.5 41 L39 41 Z" fill={kit.secondary} />
      <rect x="25" y="31" width="14" height="1.8" fill={kit.tertiary} />
      <path d="M24 24 L19 37 L21.5 38 L26 27 Z M40 24 L45 37 L42.5 38 L38 27 Z" fill={kit.primary} stroke="#0b0d11" strokeWidth="0.6" />
      <path d="M25 41 L26 58 L30.5 58 L32 44 L33.5 58 L38 58 L39 41 Z" fill={kit.secondary} stroke="#0b0d11" strokeWidth="0.8" />
      <rect x="25.5" y="49" width="13" height="1.5" fill={kit.tertiary} />
    </svg>
  );
}

const FIELDS: { k: keyof Omit<KitColours, "floor" | "wordmark">; label: string }[] = [
  { k: "primary", label: "Suit and walls" },
  { k: "secondary", label: "Suit panels" },
  { k: "tertiary", label: "Stripes and trim" },
  { k: "helmet", label: "Helmets" },
  { k: "accent", label: "Garage accent" },
  { k: "blanket", label: "Tyre blankets" },
];

const download = (bytes: Uint8Array, name: string) => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export function TeamKitCard({ teamColour, teamName }: TeamKitCardProps) {
  const [tick, setTick] = useState(0);
  useEffect(() => onKitsChange(() => setTick((n) => n + 1)), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tick: the kits on offer changed
  const kits = useMemo(() => allKits(), [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tick
  const chosen = useMemo(() => chosenKitId(), [tick]);
  const own: TeamKit = { ...kitFromColour(teamColour), id: "", name: "Team colours", author: "", source: "built-in" };
  const [editing, setEditing] = useState<({ id?: string; name: string } & KitColours) | null>(null);
  const [author, setAuthor] = useState(teamName);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const current = kits.find((k) => k.id === chosen) ?? own;
  const startEditing = (from: TeamKit) =>
    setEditing({
      primary: from.primary,
      secondary: from.secondary,
      tertiary: from.tertiary,
      helmet: from.helmet,
      accent: from.accent,
      blanket: from.blanket,
      floor: from.floor,
      wordmark: from.wordmark,
      ...(from.source === "mine" ? { id: from.id } : {}),
      name: from.source === "mine" ? from.name : `${from.name} (mine)`,
    });

  const packOf = (k: { name: string } & KitColours) => {
    const manifest = kitPackManifest(k, author.trim() || "creator");
    return { manifest, zip: zipStored([{ path: "mod.json", data: JSON.stringify(manifest, null, 2) }]) };
  };

  const publish = async (k: { name: string } & KitColours) => {
    setBusy(true);
    setNote("Checking the package…");
    const { manifest, zip } = packOf(k);
    const blob = new Blob([zip as BlobPart], { type: "application/zip" });
    const d = await describePackage(await zipSource(blob), modDefinitions());
    if (!d.ok) {
      setBusy(false);
      return setNote(`The package didn't check out: ${d.errors.join("; ")}`);
    }
    const r = await publishPackage(
      {
        packageId: d.id,
        kind: "kit",
        title: String(manifest.name),
        description: String(manifest.description),
        version: d.version,
        license: "CC-BY-4.0",
        contentHash: d.hash,
        rights: { ownWork: true, statement: "Made in Overline's team kit editor: colours and a name, no artwork from anyone else." },
        provenance: { tool: "Overline team kit editor", at: new Date().toISOString() },
      },
      blob,
    );
    setBusy(false);
    setNote(r.ok ? "Sent to the marketplace. It goes live once it is reviewed." : `Not sent: ${r.reason}`);
  };

  return (
    <Card
      title="Team kit"
      description="What your pit crew wears and how your garage looks, here and in the pit lane."
      action={<Badge tone="neutral">{current.name}</Badge>}
      bodyClassName="flex flex-col gap-3"
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {[own, ...kits].map((k) => {
          const on = (k.id || null) === (chosen && kits.some((x) => x.id === chosen) ? chosen : null);
          return (
            <button
              key={k.id || "own"}
              type="button"
              onClick={() => chooseKit(k.id || null)}
              aria-pressed={on}
              className={`flex flex-col items-center gap-1 rounded-lc-row border p-2 text-center transition-colors ${on ? "border-lc-volt bg-lc-titanium" : "border-lc-line bg-lc-well hover:border-lc-keyline"}`}
            >
              <KitPreview kit={k} />
              <span className="lc-body-sm max-w-full truncate">{k.name}</span>
              <span className="lc-hint max-w-full truncate">{k.source === "package" ? `by ${k.author}` : k.source === "mine" ? "yours" : k.id ? "Overline" : "your colour"}</span>
            </button>
          );
        })}
      </div>

      {editing ? (
        <div className="flex flex-col gap-3 rounded-lc-row border border-lc-line bg-lc-well p-3">
          <div className="flex flex-wrap items-start gap-4">
            <KitPreview kit={editing} size={120} />
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
              {FIELDS.map((f) => (
                <label key={f.k} className="flex items-center gap-2">
                  <input
                    type="color"
                    value={editing[f.k]}
                    onChange={(e) => setEditing({ ...editing, [f.k]: e.target.value })}
                    className="h-8 w-10 cursor-pointer rounded border border-lc-line bg-transparent"
                  />
                  <span className="lc-body-sm">{f.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <TextField label="Kit name" value={editing.name} maxLength={40} onChange={(v) => setEditing({ ...editing, name: v })} />
            <TextField label="Wordmark on the wall" value={editing.wordmark ?? ""} maxLength={24} placeholder={teamName} onChange={(v) => setEditing({ ...editing, wordmark: v || undefined })} />
            <div className="flex flex-col gap-1">
              <span className="lc-field-label">Garage floor</span>
              <Segmented
                aria-label="Garage floor"
                options={[
                  { id: "light", label: "Light" },
                  { id: "dark", label: "Dark" },
                ]}
                value={editing.floor}
                onChange={(floor) => setEditing({ ...editing, floor })}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                const id = saveMyKit(editing);
                chooseKit(id);
                setEditing(null);
                setNote("Kept, and your team wears it.");
              }}
            >
              Save and wear it
            </Button>
            {editing.id?.startsWith("mine:") ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  removeMyKit(editing.id!);
                  setEditing(null);
                }}
              >
                Delete it
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          {current.source === "package" && current.packageId && importedKits().some((k) => k.id === current.id) ? (
            <Button size="sm" variant="ghost" onClick={() => removeImportedPackage(current.packageId!)}>
              Remove this pack
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => startEditing(current)}>
            {current.source === "mine" ? "Edit this kit" : "Make a kit from this one"}
          </Button>
          <TextField label="Creator name for packages" value={author} maxLength={40} onChange={setAuthor} className="max-w-[220px]" />
          <Button size="sm" variant="ghost" onClick={() => download(packOf(current).zip, `${String(packOf(current).manifest.id)}.zip`)}>
            Export as a package
          </Button>
          {servicesConnection() ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void publish(current)}>
              Publish to the marketplace
            </Button>
          ) : null}
        </div>
      )}
      <span className="lc-hint" aria-live="polite">
        {note ||
          "More kits come from the marketplace (Overline Cloud, in the menu: Add to game) or a package in the Mods panel. A package's mod.json lists them under \"kits\": see docs/modding.md."}
      </span>
    </Card>
  );
}
