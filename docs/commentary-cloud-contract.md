# Overline Cloud × race commentary: integration contract

**Status:** draft v1, written against the game's side (`src/lib/commentary`). The Overline Cloud endpoints below do not
exist yet, except `/v1/chat`, which the game already uses with purpose `commentary`. The game runs fully without any of
them.

| Part | Game side today |
|---|---|
| Lines (§3) | Implemented: `CommentaryAiProvider`, sent through `/v1/chat` until `/v1/commentary/generate` exists |
| Grounding check | Implemented (`groundLines`) |
| Remote config (§2) | The interface is in place (`CommentaryRemoteConfig`, the `remote` option). Not fetched until the endpoint exists. |
| News (§4) | `NewsProvider` and the cache are in place. No provider until the endpoint exists. |
| Cloud audio | `ClipVoice` is in place, with no provider yet |
| Telemetry (§5) | `DirectorStats` are collected. Not sent until the endpoint exists. |

**Flow when the cloud orchestrates:**

```
Game simulation → CommentaryDetector (events) → CommentaryDirector → [Overline Cloud: orchestration → model → voice] → VoiceOutput → game audio
```

The director stays in the game: it decides what is worth saying and when. The cloud only answers "how to say this",
and optionally gives audio. Removing the cloud removes nothing but AI lines and cloud voices.

## 1. Authentication

- Same as the rest of Overline Services: a bearer key from `servicesConnection()` (Settings → Audio → Race engineer AI →
  Overline Cloud).
- Requests carry `Authorization: Bearer <key>` and `X-Overline-Client: game/<build id>`.
- The game never sends the player's name, account e-mail or anything personal. Driver names in payloads are the race's
  (AI or career rival names, and the player's display name only if they set one).

## 2. Configuration: `GET /v1/features/commentary`

Response (`CommentaryRemoteConfig` in `config.ts`; every field optional):

```json
{
  "aiAllowed": true,
  "newsAllowed": false,
  "personalityVersion": "booth-2026.12-a",
  "maxAiCallsPerRace": 120,
  "minAiIntervalS": 4,
  "aiBudgetMs": 2600,
  "voice": { "provider": "cloud-tts", "lead": "voice-id-a", "analyst": "voice-id-b" },
  "ttl": 3600
}
```

- Fetched at most once a session, and cached for its `ttl`.
- The cloud can narrow what the player allowed, never widen it. For example, `aiAllowed: false` stops AI lines even with
  the player's AI switch on. Nothing remote turns commentary on.

## 3. Generate lines: `POST /v1/commentary/generate`

Request body: `CommentaryAiRequest` from `ai.ts`, as JSON.

```json
{
  "event": {
    "id": "newLeader-42", "kind": "newLeader", "atMs": 269600, "lap": 5, "importance": 1,
    "drivers": [{ "code": "LAN", "name": "Lana Ferreira", "short": "Ferreira", "player": false },
                { "code": "KIP", "name": "Kiprono Mutai", "short": "Mutai", "player": false }],
    "player": false,
    "facts": { "position": 1, "lapsTogether": 3, "gapS": 0.4, "totalLaps": 10 },
    "staleAtMs": 278600, "serious": false
  },
  "story": {
    "track": "Elderhill Raceway", "lap": 5, "totalLaps": 10, "phase": "middle",
    "order": [{ "pos": 1, "code": "LAN", "name": "Lana Ferreira", "gapToLeaderS": 0, "tyre": "soft", "stops": 0 }],
    "stories": [{ "kind": "leadPressure", "drivers": ["KIP", "LAN"], "facts": { "gapS": 0.4, "laps": 2 }, "mentions": 1 }],
    "recentEvents": ["lap 4: LAN and KIP fighting for P1, 0.4 s"],
    "weather": { "rainPct": 0 }, "vsc": false
  },
  "speakers": ["lead", "analyst"],
  "tone": "excited",
  "technical": 2,
  "recentLines": ["Ferreira is all over the back of the leader, Mutai."],
  "news": [],
  "language": "en",
  "personalityVersion": "booth-2026.12-a"
}
```

Response: `CommentaryAiResponse`.

```json
{
  "lines": [
    { "speaker": "lead", "tone": "excited", "text": "Ferreira finally finds a way past Mutai, and leads at Elderhill!" },
    { "speaker": "analyst", "tone": "measured", "text": "Three laps in that wake, Nia. Patience, then the move." }
  ],
  "model": "provider/model-id",
  "tokens": 182,
  "audio": [{ "speaker": "lead", "url": "https://…/clip.ogg", "expiresAt": "…" }]
}
```

**Server rules:**
- At most 2 lines, each at most 28 words.
- Speakers only from `speakers`.
- Numbers and names only from the request.
- No humour when `event.serious`.
- A news line sets `newsId` to an id from `news`.
- The prompt and personality are the server's to version (`personalityVersion`). The game's own `BOOTH_PROMPT` is the
  reference.

**The game re-checks everything** with `groundLines`, whatever the server says. A line that fails is dropped. If none is
left, the game's library line is said.

**Audio (optional):** `audio[]` gives a clip per line. The game plays clips through `ClipVoice`, which ducks under the
engineer, and falls back to browser speech when a clip is missing or fails.

**Timing:**
- The game aborts the request at `min(aiBudgetMs, event stale time − 1.5 s)` and says its library line.
- The server should answer within 1.5 s at p50 and 2.5 s at p95.
- A late answer is discarded by the game, so the server need not cancel anything.

## 3a. Speech: `POST /v1/audio/speech`

OpenAI-compatible, so the same client works with a local Kokoro-FastAPI server.

Request: `{ "model": "kokoro", "input": "<line, under 400 characters>", "voice": "bf_emma", "speed": 1.05, "response_format": "wav" }`

Response: `audio/wav`, mono, 24 kHz or more. Anything over 6.5 s to the first byte is too late: the game uses the browser
voice for that line. The voice ids are Kokoro's (`bf_emma`, `bm_george`, …); a server that doesn't know one should use
its nearest voice rather than fail.

## 4. News: `GET /v1/news/motorsport?since=<ISO>&limit=20`

Response: `NewsItem[]` from `news.ts`.

```json
[{ "id": "n-2026-12-14-01", "headline": "…", "summary": "…", "source": "FIA", "url": "https://…",
   "publishedAt": "2026-12-14T09:00:00Z", "fetchedAt": "2026-12-15T10:00:00Z", "verified": true, "tags": ["regulations"] }]
```

**Server rules:**
- Only items a person or a trusted feed has verified.
- `source` must be one of the game's approved sources (`APPROVED_SOURCES`). The list is to move to this config.
- No rumour, and no item older than 14 days.

**When the game fetches:** outside the live commentary path (when a race loads, then hourly). It filters again, and
offers at most one item per quiet spell, each item used once a race.

## 5. Telemetry: `POST /v1/telemetry/commentary` (batched, at the end of a race)

```json
{ "personalityVersion": "booth-2026.12-a", "provider": "overline-cloud", "role": "driver", "preset": "driverFocus",
  "events": 214, "said": 31, "aiCalls": 18, "aiUsed": 14, "aiRejectedLines": 3, "aiFailures": 1, "aiLate": 2,
  "interruptions": 4, "resumed": 3, "aiLatencyMsP50": 1140, "aiLatencyMsP95": 2210 }
```

- These are `DirectorStats`, aggregated.
- No race text, no lines and no names are sent.
- Sent only if the player has the usage counter on (`docs/TELEMETRY.md`).

## 6. Failures

| Failure | What the game does |
|---|---|
| No connection, or no key | Library only. The commentary is unchanged otherwise. |
| `401`, `403`, `402` (out of credits) | Library for that event. Each later event tries again, within the call cap. The settings check shows the reason. |
| `429` | Library for that event. The next call waits `minAiIntervalS`. Honouring `Retry-After` comes with the dedicated endpoint. |
| `5xx`, timeout, malformed JSON | That event gets the library line. The next event tries again, within the call cap. |
| Lines fail the check | Those lines are dropped, and the library line is said if none is left. Counted in `aiRejectedLines`. |
| Config fetch fails | Built-in defaults (section 2). |
| News fetch fails | No news. Retried in an hour. |
| Audio clip or speech fails | Browser speech for that line. Three in a row: the browser voice until a line works again. |

## 7. Versioning

- The request and response carry `personalityVersion`. The endpoints are under `/v1/`.
- New fields are additive. The game ignores unknown fields, and the server must accept requests without optional ones.
