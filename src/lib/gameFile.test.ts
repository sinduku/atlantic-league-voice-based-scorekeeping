import { describe, expect, it } from "vitest";
import { INITIAL_GAME_STATE, applyPlayToState, type GameState } from "@/types/game";
import type { LoggedPlay } from "./boxScore";
import { checkPlay } from "./checkPlay";
import { gameFileText, readGameFile, type GameSnapshot } from "./gameFile";
import { newLineup } from "./lineup";
import { parseShorthand } from "./shorthand";

function playGame(calls: string[]) {
  let state: GameState = INITIAL_GAME_STATE;
  const log: LoggedPlay[] = [];
  calls.forEach((c, i) => {
    const play = { ...checkPlay(parseShorthand(c, state)!, state).play, pitches: ["B", "X"], challenge: i === 1 ? { team: "home" as const, result: "stands" as const } : null };
    const after = applyPlayToState(state, play);
    log.push({ play, before: state, after, slot: i % 9 });
    state = after;
  });
  return { log, state };
}

const snapshot = (log: LoggedPlay[]): GameSnapshot => ({
  teamNames: { away: "York Revolution", home: "Long Island Ducks" },
  innings: 7,
  startedAt: "2026-12-03T18:00:00.000Z",
  lineups: { away: newLineup(["A", "B", "C", "D", "E", "F", "G", "H", "I"], "P"), home: { slots: [], pitchers: [] } },
  pitchCounts: { "home:p": 3 },
  markedUp: { away: null, home: 2 },
  pendingPitches: ["B", "C"],
  log,
});

describe("game files", () => {
  it("round-trips a game: same plays, same score, same bases", () => {
    const { log, state } = playGame(["walk", "walk", "6-3", "F8", "walk", "K", "E5"]);
    const opened = readGameFile(gameFileText(snapshot(log)));
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.game.state).toEqual(state);
    expect(opened.game.log.map((e) => e.play)).toEqual(log.map((e) => e.play));
    expect(opened.game.log.map((e) => e.slot)).toEqual(log.map((e) => e.slot));
    expect(opened.game.problems).toEqual([]);
    expect(opened.game).toMatchObject({ innings: 7, pendingPitches: ["B", "C"], markedUp: { away: null, home: 2 }, pitchCounts: { "home:p": 3 } });
    expect(opened.game.lineups.away.slots[0]).toEqual(["A"]);
    expect(opened.game.log[1].play.challenge).toEqual({ team: "home", result: "stands" });
  });

  it("opens an empty game", () => {
    const opened = readGameFile(gameFileText(snapshot([])));
    expect(opened.ok && opened.game.state).toEqual(INITIAL_GAME_STATE);
  });

  it("works the score out from the plays, not from anything the file says", () => {
    const { log } = playGame(["walk", "walk", "walk", "walk"]);
    const file = JSON.parse(gameFileText(snapshot(log)));
    file.game.score = { away: 99, home: 0 };
    const opened = readGameFile(JSON.stringify(file));
    expect(opened.ok && opened.game.state.score).toEqual({ away: 1, home: 0 });
  });

  it("reports plays a hand-edited file broke instead of hiding them", () => {
    const { log } = playGame(["walk", "6-4-3", "F8"]);
    const file = JSON.parse(gameFileText(snapshot(log)));
    file.game.plays.splice(0, 1); // the double play now has nobody on first
    const opened = readGameFile(JSON.stringify(file));
    expect(opened.ok).toBe(true);
    expect(opened.ok && opened.game.problems.length).toBeGreaterThan(0);
  });

  it.each([
    ["not JSON", "{oops", "isn't valid JSON"],
    ["another app's file", JSON.stringify({ app: "other", game: {} }), "isn't a Voice Scorekeeper game file"],
    ["a newer version", JSON.stringify({ app: "voice-scorekeeper", version: 99, game: {} }), "newer version"],
    ["a play missing its action", JSON.stringify({ app: "voice-scorekeeper", version: 1, game: { teamNames: { away: "A", home: "B" }, plays: [{ play: { description: "x" } }] } }), "damaged"],
    ["four RBI too many", JSON.stringify({ app: "voice-scorekeeper", version: 1, game: { teamNames: { away: "A", home: "B" }, plays: [{ play: { action: "single", description: "", runners: [], rbi: 9, outs_recorded: 0, fielders_involved: [], confidence: "high" } }] } }), "damaged"],
    ["an empty file", "", "isn't valid JSON"],
  ])("refuses %s", (_, text, message) => {
    const opened = readGameFile(text);
    expect(opened.ok).toBe(false);
    expect("error" in opened ? opened.error : "").toContain(message);
  });

  it("fills in what an older, smaller file leaves out", () => {
    const opened = readGameFile(JSON.stringify({ app: "voice-scorekeeper", version: 1, game: { teamNames: { away: "A", home: "B" }, plays: [] } }));
    expect(opened.ok && opened.game).toMatchObject({ innings: 9, pendingPitches: [], pitchCounts: {}, lineups: { away: { slots: [] } } });
  });
});
