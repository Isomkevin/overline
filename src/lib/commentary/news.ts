/**
 * Real-world motorsport news for the AI booth, optional and off by default.
 *
 * - Fetched outside the live commentary path (once when a race loads, then at most hourly), from a `NewsProvider`.
 *   The game has no news source of its own: Overline Cloud is to provide verified items (docs/commentary-cloud-contract.md,
 *   `GET /v1/news/motorsport`). Until it does, no provider is set and the booth simply has no news.
 * - Each item keeps its source, its URL, when it was published and when it was fetched. Only items marked verified,
 *   from an approved source and published within `MAX_AGE_DAYS` are offered, and at most a couple a race, in quiet
 *   spells only.
 * - The AI is told they are real-world news, not part of the race; a line using one must name the item it used, or
 *   the grounding check drops it.
 */
export interface NewsItem {
  id: string;
  headline: string;
  summary?: string;
  source: string;
  url: string;
  /** ISO times */
  publishedAt: string;
  fetchedAt: string;
  verified: boolean;
  tags?: string[];
}

export interface NewsProvider {
  readonly id: string;
  fetch(signal: AbortSignal): Promise<NewsItem[]>;
}

export const MAX_AGE_DAYS = 14;
export const APPROVED_SOURCES = new Set(["Formula 1 (official)", "FIA", "Autosport", "Motorsport.com", "The Race", "Racer", "Reuters", "Associated Press", "BBC Sport"]);

export class NewsCache {
  private items: NewsItem[] = [];
  private fetchedAt = 0;
  private used = new Set<string>();
  private inFlight: Promise<void> | null = null;

  constructor(private provider: NewsProvider | null) {}

  setProvider(p: NewsProvider | null): void {
    this.provider = p;
    this.items = [];
    this.fetchedAt = 0;
  }

  /** Refresh if stale: never awaited by the live path */
  refresh(nowMs = Date.now()): void {
    if (!this.provider || this.inFlight || nowMs - this.fetchedAt < 3600_000) return;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    this.inFlight = this.provider
      .fetch(ac.signal)
      .then((xs) => {
        this.items = xs.filter((x) => usable(x, nowMs));
        this.fetchedAt = nowMs;
      })
      .catch(() => {
        this.fetchedAt = nowMs; // try again in an hour; the race goes on without news
      })
      .finally(() => {
        clearTimeout(timer);
        this.inFlight = null;
      });
  }

  /** Up to `n` items not yet used this race, still fresh */
  offer(n = 1, nowMs = Date.now()): NewsItem[] {
    return this.items.filter((x) => !this.used.has(x.id) && usable(x, nowMs)).slice(0, n);
  }

  markUsed(id: string): void {
    this.used.add(id);
  }

  newRace(): void {
    this.used.clear();
  }
}

export function usable(x: NewsItem, nowMs = Date.now()): boolean {
  const t = Date.parse(x.publishedAt);
  return x.verified && APPROVED_SOURCES.has(x.source) && Number.isFinite(t) && nowMs - t <= MAX_AGE_DAYS * 86400_000 && t <= nowMs + 3600_000 && !!x.url;
}
