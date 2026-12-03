import { supabase } from "@/integrations/supabase/client";
import { REGULATION_INNINGS, type GameState, type Play } from "@/types/game";
import type { LoggedPlay, Team } from "@/lib/boxScore";
import { replayLog } from "@/lib/replay";

// A game anyone can follow from a link: the plays the scorer has confirmed,
// read back from the database and played through from the first pitch, the
// same way an edit replays the game. Nothing here writes.

export interface PlayRow {
  play_index: number;
  created_at: string;
  data: unknown;
}

export interface GameRow {
  id: string;
  home_team: string | null;
  away_team: string | null;
  created_at: string;
}

export interface SharedGame {
  teamNames: Record<Team, string>;
  startedAt: string;
  log: LoggedPlay[];
  state: GameState;
  // rows that couldn't be read as plays, skipped
  skipped: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGameId = (id: string | undefined): id is string => !!id && UUID.test(id);

// enough of a play to score it; anything else it carries is kept
function asPlay(data: unknown): Play | null {
  if (!data || typeof data !== "object") return null;
  const p = data as Record<string, unknown>;
  if (typeof p.action !== "string" || typeof p.description !== "string") return null;
  if (!Array.isArray(p.runners) || !p.runners.every((r) => r && typeof r === "object" && typeof r.from === "string" && typeof r.to === "string")) return null;
  if (typeof p.outs_recorded !== "number" || typeof p.rbi !== "number") return null;
  return {
    ...(p as unknown as Play),
    fielders_involved: Array.isArray(p.fielders_involved) ? (p.fielders_involved as string[]) : [],
  };
}

// The rows as saved: in play_index order, and if a play's slot was written
// twice (an undo racing a save), the newest row wins
export function buildSharedGame(game: GameRow, rows: PlayRow[], innings = REGULATION_INNINGS): SharedGame {
  const latest = new Map<number, PlayRow>();
  for (const row of rows) {
    const had = latest.get(row.play_index);
    if (!had || Date.parse(row.created_at) >= Date.parse(had.created_at)) latest.set(row.play_index, row);
  }
  let skipped = 0;
  const plays: { play: Play; slot: null }[] = [];
  for (const [, row] of [...latest.entries()].sort((a, b) => a[0] - b[0])) {
    const play = asPlay(row.data);
    if (play) plays.push({ play, slot: null });
    else skipped++;
  }
  const { log, state } = replayLog(plays, innings);
  return {
    teamNames: { away: game.away_team?.trim() || "Away", home: game.home_team?.trim() || "Home" },
    startedAt: game.created_at,
    log,
    state,
    skipped,
  };
}

export type LoadResult = { ok: true; game: SharedGame } | { ok: false; reason: "not-found" | "error"; message: string };

export async function loadSharedGame(id: string, innings = REGULATION_INNINGS): Promise<LoadResult> {
  if (!isGameId(id)) return { ok: false, reason: "not-found", message: "That link doesn't point to a game." };
  try {
    const [game, plays] = await Promise.all([
      supabase.from("games").select("id, home_team, away_team, created_at").eq("id", id).maybeSingle(),
      supabase.from("plays").select("play_index, created_at, data").eq("game_id", id).order("play_index", { ascending: true }),
    ]);
    if (game.error) return { ok: false, reason: "error", message: game.error.message };
    if (!game.data) return { ok: false, reason: "not-found", message: "There's no game at this link. It may have been reset." };
    if (plays.error) return { ok: false, reason: "error", message: plays.error.message };
    return { ok: true, game: buildSharedGame(game.data as GameRow, (plays.data ?? []) as PlayRow[], innings) };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : "Couldn't reach the database." };
  }
}

// the link to send: the game's page, and its length when it isn't nine
export function shareUrl(origin: string, base: string, id: string, innings = REGULATION_INNINGS): string {
  const root = base.endsWith("/") ? base : `${base}/`;
  return `${origin}${root}game/${id}${innings !== REGULATION_INNINGS ? `?innings=${innings}` : ""}`;
}
