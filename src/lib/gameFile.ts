import { z } from "zod";
import { REGULATION_INNINGS, type GameState, type Play } from "@/types/game";
import type { LoggedPlay, Team } from "@/lib/boxScore";
import type { Lineups } from "@/lib/lineup";
import type { PitchCode } from "@/lib/pitches";
import { replayLog, type ReplayProblem } from "@/lib/replay";

// A whole game as one JSON file: the plays in order with everything the
// scorer settled about them, plus the teams, lineups and the at bat in
// progress. Scores, outs and bases aren't stored; they're worked out again
// from the plays when the file is opened, the same way an edit replays the
// game, so a file can't carry a score that doesn't follow from its plays.

export const GAME_FILE_APP = "voice-scorekeeper";
export const GAME_FILE_VERSION = 1;
// far more than any real game, small enough to refuse a wrong file quickly
const MAX_PLAYS = 2000;
const MAX_BYTES = 5_000_000;

export interface GameSnapshot {
  teamNames: Record<Team, string>;
  innings: number;
  startedAt: string;
  lineups: Lineups;
  pitchCounts: Record<string, number>;
  markedUp: Record<Team, number | null>;
  pendingPitches: PitchCode[];
  log: LoggedPlay[];
}

export interface OpenedGame extends Omit<GameSnapshot, "log"> {
  log: LoggedPlay[];
  state: GameState;
  // plays that no longer add up when the game is replayed (a hand-edited file)
  problems: ReplayProblem[];
}

const name = z.string().max(80);
const runner = z.object({ from: z.string().max(10), to: z.string().max(10), runner: z.string().max(80).nullable().optional() });
// the fields scoring depends on are checked; anything else a play carries
// (pitches, spray spot, challenge, hit details) is kept as it is
const playSchema = z
  .object({
    action: z.string().min(1).max(40),
    description: z.string().max(500),
    runners: z.array(runner).max(8),
    rbi: z.number().int().min(0).max(4),
    outs_recorded: z.number().int().min(0).max(3),
    fielders_involved: z.array(z.string().max(4)).max(10),
    confidence: z.enum(["high", "medium", "low"]),
    batter: name.nullable().optional(),
    pitcher: name.nullable().optional(),
    pitches: z.array(z.enum(["B", "C", "S", "F", "T", "X", "H"])).max(40).nullable().optional(),
  })
  .passthrough();
const teamLineup = z.object({ slots: z.array(z.array(name).max(20)).max(9), pitchers: z.array(name).max(30) });

const fileSchema = z.object({
  app: z.literal(GAME_FILE_APP),
  version: z.number().int(),
  exportedAt: z.string().optional(),
  game: z.object({
    teamNames: z.object({ away: name, home: name }),
    innings: z.number().int().min(1).max(30).default(REGULATION_INNINGS),
    startedAt: z.string().max(40).optional(),
    lineups: z.object({ away: teamLineup, home: teamLineup }).default({ away: { slots: [], pitchers: [] }, home: { slots: [], pitchers: [] } }),
    pitchCounts: z.record(z.number().int().min(0).max(500)).default({}),
    markedUp: z.object({ away: z.number().int().min(0).max(8).nullable(), home: z.number().int().min(0).max(8).nullable() }).default({ away: null, home: null }),
    pendingPitches: z.array(z.enum(["B", "C", "S", "F", "T"])).max(20).default([]),
    plays: z.array(z.object({ play: playSchema, slot: z.number().int().min(0).max(8).nullable().optional() })).max(MAX_PLAYS),
  }),
});

export function gameFileText(game: GameSnapshot, now = new Date()): string {
  return JSON.stringify(
    {
      app: GAME_FILE_APP,
      version: GAME_FILE_VERSION,
      exportedAt: now.toISOString(),
      game: {
        teamNames: game.teamNames,
        innings: game.innings,
        startedAt: game.startedAt,
        lineups: game.lineups,
        pitchCounts: game.pitchCounts,
        markedUp: game.markedUp,
        pendingPitches: game.pendingPitches,
        plays: game.log.map(({ play, slot }) => ({ play, slot: slot ?? null })),
      },
    },
    null,
    2
  );
}

export type ReadResult = { ok: true; game: OpenedGame } | { ok: false; error: string };

export function readGameFile(text: string): ReadResult {
  if (text.length > MAX_BYTES) return { ok: false, error: "That file is too big to be a game file." };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  if (!raw || typeof raw !== "object" || (raw as { app?: unknown }).app !== GAME_FILE_APP) {
    return { ok: false, error: "That isn't a Voice Scorekeeper game file." };
  }
  if (typeof (raw as { version?: unknown }).version === "number" && (raw as { version: number }).version > GAME_FILE_VERSION) {
    return { ok: false, error: "That game file was made by a newer version of the app." };
  }
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.join(".");
    return { ok: false, error: `The game file is damaged (${where || "file"}: ${issue.message}).` };
  }
  const g = parsed.data.game;
  const plays = g.plays.map(({ play, slot }) => ({ play: play as unknown as Play, slot: slot ?? null }));
  const replayed = replayLog(plays, g.innings);
  return {
    ok: true,
    game: {
      // the schema has checked these; the casts only tell the compiler so
      teamNames: g.teamNames as Record<Team, string>,
      innings: g.innings,
      startedAt: g.startedAt && !Number.isNaN(Date.parse(g.startedAt)) ? g.startedAt : new Date().toISOString(),
      lineups: g.lineups as Lineups,
      pitchCounts: g.pitchCounts as Record<string, number>,
      markedUp: g.markedUp as Record<Team, number | null>,
      pendingPitches: g.pendingPitches as PitchCode[],
      log: replayed.log,
      state: replayed.state,
      problems: replayed.problems,
    },
  };
}
