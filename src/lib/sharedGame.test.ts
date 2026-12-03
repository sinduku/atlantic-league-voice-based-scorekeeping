import { describe, expect, it } from "vitest";
import { INITIAL_GAME_STATE, applyPlayToState, type GameState } from "@/types/game";
import { checkPlay } from "./checkPlay";
import { parseShorthand } from "./shorthand";
import { buildSharedGame, isGameId, shareUrl, type PlayRow } from "./sharedGame";

const GAME = { id: "6f1d2c3b-1a2b-4c3d-9e8f-0123456789ab", home_team: "Long Island Ducks", away_team: "York Revolution", created_at: "2026-12-03T23:05:00Z" };

function rows(calls: string[]): { rows: PlayRow[]; state: GameState } {
  let state: GameState = INITIAL_GAME_STATE;
  const out: PlayRow[] = [];
  calls.forEach((c, i) => {
    const play = checkPlay(parseShorthand(c, state)!, state).play;
    state = applyPlayToState(state, play);
    out.push({ play_index: i, created_at: `2026-12-03T23:${String(10 + i).padStart(2, "0")}:00Z`, data: play });
  });
  return { rows: out, state };
}

describe("the shared game", () => {
  it("rebuilds the game from the saved plays", () => {
    const { rows: saved, state } = rows(["walk", "walk", "F8", "6-3", "K", "walk"]);
    const game = buildSharedGame(GAME, saved);
    expect(game.state).toEqual(state);
    expect(game.log).toHaveLength(6);
    expect(game.teamNames).toEqual({ away: "York Revolution", home: "Long Island Ducks" });
    expect(game.skipped).toBe(0);
  });

  it("puts rows in play order whatever order they arrive in", () => {
    const { rows: saved, state } = rows(["walk", "F8", "K", "walk"]);
    expect(buildSharedGame(GAME, [...saved].reverse()).state).toEqual(state);
  });

  it("keeps the newest row when a play was saved twice", () => {
    const { rows: saved } = rows(["walk", "F8"]);
    const k = checkPlay(parseShorthand("K", INITIAL_GAME_STATE)!, INITIAL_GAME_STATE).play;
    // the first play was later corrected to a strikeout
    const corrected: PlayRow = { play_index: 0, created_at: "2026-12-03T23:59:00Z", data: k };
    const game = buildSharedGame(GAME, [...saved, corrected]);
    expect(game.log[0].play.action).toBe("strikeout");
    expect(game.log).toHaveLength(2);
  });

  it("skips rows that aren't plays instead of failing", () => {
    const { rows: saved } = rows(["walk", "K"]);
    const bad: PlayRow[] = [
      { play_index: 2, created_at: "2026-12-03T23:30:00Z", data: null },
      { play_index: 3, created_at: "2026-12-03T23:31:00Z", data: { action: "single" } },
      { play_index: 4, created_at: "2026-12-03T23:32:00Z", data: "walk" },
    ];
    const game = buildSharedGame(GAME, [...saved, ...bad]);
    expect(game.log).toHaveLength(2);
    expect(game.skipped).toBe(3);
  });

  it("shows a game with no plays yet, and names missing teams", () => {
    const game = buildSharedGame({ ...GAME, home_team: null, away_team: "  " }, []);
    expect(game.state).toEqual(INITIAL_GAME_STATE);
    expect(game.teamNames).toEqual({ away: "Away", home: "Home" });
  });

  it("ends a seven-inning game after seven", () => {
    // home scores once in the first, then strikeouts the rest of the way
    const { rows: saved } = rows(["K", "K", "K", "walk", "walk", "walk", "walk", "K", "K", "K", ...Array.from({ length: 33 }, () => "K")]);
    expect(buildSharedGame(GAME, saved, 7).state.final).toBe(true);
    expect(buildSharedGame(GAME, saved, 9).state.final).toBeFalsy();
  });

  it("only takes real game ids", () => {
    expect(isGameId(GAME.id)).toBe(true);
    for (const id of [undefined, "", "123", "../plays", `${GAME.id}x`]) expect(isGameId(id)).toBe(false);
  });

  it("builds the link under the site's path, with the game length when it isn't nine", () => {
    expect(shareUrl("https://sinduku.github.io", "/atlantic-league-voice-based-scorekeeping/", GAME.id)).toBe(
      `https://sinduku.github.io/atlantic-league-voice-based-scorekeeping/game/${GAME.id}`
    );
    expect(shareUrl("http://localhost:8080", "/", GAME.id, 7)).toBe(`http://localhost:8080/game/${GAME.id}?innings=7`);
  });
});
