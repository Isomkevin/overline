/**
 * The race's pit stops, kept for the Paddock: each stop the player's crew made in a race (its time in the box, what
 * went wrong) is written here as it happens, by career, so the garage's screens and the pit crew's card show how the
 * crew did when it counted. Local to this browser, like the rest of the Paddock's save.
 */
const KEY = "overline.paddock.pitlog";
const KEEP = 24;

export interface LoggedStop {
  /** When it happened (ms since epoch), the circuit, the lap */
  at: number;
  trackId: string;
  lap: number;
  /** Seconds stationary in the box, and the job that went wrong, if any */
  stationaryS: number;
  error: string | null;
  compound?: string;
}

function readAll(): Record<string, LoggedStop[]> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, LoggedStop[]>) : {};
  } catch {
    return {};
  }
}

/** A stop made: kept under its career (or "practice" outside one), newest first */
export function logRaceStop(careerId: string | null | undefined, stop: LoggedStop): void {
  try {
    const all = readAll();
    const k = careerId || "practice";
    all[k] = [stop, ...(all[k] ?? [])].slice(0, KEEP);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* the log is a nicety: a full or blocked storage loses it */
  }
}

/** The stops a career's races have had, newest first */
export function raceStops(careerId: string | null | undefined): LoggedStop[] {
  return readAll()[careerId || "practice"] ?? [];
}
