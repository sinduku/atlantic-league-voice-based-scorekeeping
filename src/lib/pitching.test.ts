import { describe, expect, it } from "vitest";
import { crossedMark, era, inningsPitched, pitcherAlerts, pitcherKey, pitchingLines, UNNAMED_PITCHER } from "./pitching";
import type { LoggedPlay } from "./boxScore";
import { INITIAL_GAME_STATE, applyPlayToState, type GameState, type Play } from "@/types/game";

const play = (p: Partial<Play> & Pick<Play, "action">): Play => ({
  description: p.action,
  runners: [],
  rbi: 0,
  outs_recorded: 0,
  fielders_involved: [],
  confidence: "high",
  ...p,
});

function playGame(plays: Play[]) {
  let state: GameState = INITIAL_GAME_STATE;
  const log: LoggedPlay[] = [];
  for (const p of plays) {
    const after = applyPlayToState(state, p);
    log.push({ play: p, before: state, after });
    state = after;
  }
  return log;
}

const by = (pitcher: string) => ({
  out: (batter: string) =>
    play({ action: "ground out", batter, pitcher, runners: [{ from: "home", to: "out", runner: batter }], outs_recorded: 1 }),
  k: (batter: string) =>
    play({ action: "strikeout", batter, pitcher, runners: [{ from: "home", to: "out", runner: batter }], outs_recorded: 1 }),
  walk: (batter: string) => play({ action: "walk", batter, pitcher, runners: [{ from: "home", to: "1st", runner: batter }] }),
  single: (batter: string, extra: Play["runners"] = [], rbi = 0) =>
    play({ action: "single", batter, pitcher, rbi, runners: [...extra, { from: "home", to: "1st", runner: batter }] }),
  homer: (batter: string, extra: Play["runners"] = []) =>
    play({
      action: "home run",
      batter,
      pitcher,
      rbi: extra.length + 1,
      runners: [...extra, { from: "home", to: "home", runner: batter }],
    }),
});

const holmes = by("Clay Holmes");
const diaz = by("Edwin Díaz");

describe("inningsPitched", () => {
  it.each([
    [0, "0.0"],
    [1, "0.1"],
    [3, "1.0"],
    [17, "5.2"],
    [27, "9.0"],
  ])("%i outs -> %s", (outs, ip) => {
    expect(inningsPitched(outs)).toBe(ip);
  });
});

describe("pitchingLines", () => {
  it("counts outs, batters faced and the main stats", () => {
    const [line] = pitchingLines(
      playGame([holmes.k("A"), holmes.walk("B"), holmes.single("C"), holmes.out("D"), holmes.homer("E", [
        { from: "2nd", to: "home", runner: "B" },
        { from: "1st", to: "home", runner: "C" },
      ])])
    );
    expect(line).toMatchObject({ name: "Clay Holmes", team: "home", outs: 2, bf: 5, h: 2, hr: 1, bb: 1, k: 1, r: 3 });
  });

  it("charges the home team's pitcher in the top half and the away pitcher in the bottom", () => {
    const lines = pitchingLines(playGame([holmes.out("A"), holmes.out("B"), holmes.out("C"), by("Away Ace").k("H1")]));
    expect(lines.map((l) => [l.name, l.team, l.outs])).toEqual([
      ["Away Ace", "away", 1],
      ["Clay Holmes", "home", 3],
    ]);
  });

  it("never credits more than the three outs an inning has", () => {
    const log = playGame([
      holmes.out("A"),
      holmes.out("B"),
      play({
        action: "ground out",
        batter: "C",
        pitcher: "Clay Holmes",
        outs_recorded: 2,
        runners: [{ from: "home", to: "out" }, { from: "1st", to: "out" }],
      }),
    ]);
    expect(pitchingLines(log)[0].outs).toBe(3);
  });

  it("charges a run to the pitcher who put that runner on, after a pitching change", () => {
    const log = playGame([
      holmes.walk("Soto"),
      holmes.single("Lindor", [{ from: "1st", to: "2nd", runner: "Soto" }]),
      // Díaz comes in; the single scores Soto, who Holmes walked
      diaz.single("Alonso", [
        { from: "2nd", to: "home", runner: "Soto" },
        { from: "1st", to: "2nd", runner: "Lindor" },
      ], 1),
      // and Lindor, also Holmes's runner, scores on Díaz's next pitch
      diaz.single("Nimmo", [
        { from: "2nd", to: "home", runner: "Lindor" },
        { from: "1st", to: "2nd", runner: "Alonso" },
      ], 1),
      // Alonso is Díaz's own runner
      diaz.single("Vientos", [
        { from: "2nd", to: "home", runner: "Alonso" },
        { from: "1st", to: "2nd", runner: "Nimmo" },
      ], 1),
    ]);
    const [holmesLine, diazLine] = pitchingLines(log);
    expect(holmesLine).toMatchObject({ name: "Clay Holmes", r: 2, bf: 2, h: 1, bb: 1 });
    expect(diazLine).toMatchObject({ name: "Edwin Díaz", r: 1, bf: 3, h: 3 });
  });

  it("charges the reliever for the batter's own run on a home run", () => {
    const log = playGame([holmes.walk("Soto"), diaz.homer("Lindor", [{ from: "1st", to: "home", runner: "Soto" }])]);
    const [holmesLine, diazLine] = pitchingLines(log);
    expect(holmesLine.r).toBe(1);
    expect(diazLine.r).toBe(1);
    expect(diazLine.hr).toBe(1);
  });

  it("works out whose run it was when the play only lists the batter", () => {
    // the parser listed only the batter, but Holmes's runner was on third
    const log = playGame([
      holmes.single("Soto"),
      play({ action: "stolen base", pitcher: "Clay Holmes", runners: [{ from: "1st", to: "2nd", runner: "Soto" }] }),
      play({ action: "stolen base", pitcher: "Clay Holmes", runners: [{ from: "2nd", to: "3rd", runner: "Soto" }] }),
      diaz.homer("Lindor"),
    ]);
    const [holmesLine, diazLine] = pitchingLines(log);
    expect(holmesLine.r).toBe(1);
    expect(diazLine.r).toBe(1);
  });

  it("charges the pitcher on the mound when nobody can account for a run", () => {
    // two runs claimed with nobody on base and only the batter listed
    const log = playGame([play({ action: "double", batter: "Soto", pitcher: "Clay Holmes", rbi: 2, runners: [{ from: "home", to: "2nd" }] })]);
    expect(pitchingLines(log)[0].r).toBe(2);
  });

  it("starts every half-inning with nobody's runners on base", () => {
    const log = playGame([
      holmes.walk("Soto"),
      holmes.out("A"),
      holmes.out("B"),
      holmes.out("C"),
      by("Away Ace").out("H1"),
      by("Away Ace").out("H2"),
      by("Away Ace").out("H3"),
      // a new inning: Soto walks again, this time off Díaz, and scores
      diaz.walk("Soto"),
      diaz.homer("Lindor", [{ from: "1st", to: "home", runner: "Soto" }]),
    ]);
    const holmesLine = pitchingLines(log).find((l) => l.name === "Clay Holmes")!;
    const diazLine = pitchingLines(log).find((l) => l.name === "Edwin Díaz")!;
    expect(holmesLine.r).toBe(0);
    expect(diazLine.r).toBe(2);
  });

  it("doesn't count steals and wild pitches as batters faced", () => {
    const log = playGame([
      holmes.single("Soto"),
      play({ action: "wild pitch", pitcher: "Clay Holmes", runners: [{ from: "1st", to: "2nd", runner: "Soto" }] }),
    ]);
    expect(pitchingLines(log)[0].bf).toBe(1);
  });

  it("collects plays with no pitcher named under one line", () => {
    const log = playGame([play({ action: "single", runners: [{ from: "home", to: "1st" }] })]);
    expect(pitchingLines(log)[0]).toMatchObject({ name: UNNAMED_PITCHER, team: "home", h: 1 });
  });

  it("adds the pitch count kept for each pitcher", () => {
    const log = playGame([holmes.k("A"), diaz.k("B")]);
    const lines = pitchingLines(log, { [pitcherKey("home", "Clay Holmes")]: 14 });
    expect(lines.map((l) => l.pitches)).toEqual([14, null]);
  });

  it("is empty before any plays", () => {
    expect(pitchingLines([])).toEqual([]);
  });
});

describe("earned runs", () => {
  const holmes = by("Clay Holmes");
  const reachedOnError = (batter: string) =>
    play({ action: "error", batter, pitcher: "Clay Holmes", fielders_involved: ["6"], runners: [{ from: "home", to: "1st", runner: batter }] });

  it("counts a run driven in by hits as earned", () => {
    const log = playGame([holmes.single("A"), holmes.homer("B", [{ from: "1st", to: "home", runner: "A" }])]);
    expect(pitchingLines(log)[0]).toMatchObject({ r: 2, er: 2 });
  });

  it("never counts the run of a runner who reached on an error", () => {
    const log = playGame([reachedOnError("A"), holmes.homer("B", [{ from: "1st", to: "home", runner: "A" }])]);
    expect(pitchingLines(log)[0]).toMatchObject({ r: 2, er: 1 });
  });

  it("doesn't count a run that scores on a passed ball", () => {
    const log = playGame([
      holmes.single("A"),
      play({ action: "stolen base", pitcher: "Clay Holmes", runners: [{ from: "1st", to: "2nd", runner: "A" }] }),
      play({ action: "wild pitch", pitcher: "Clay Holmes", runners: [{ from: "2nd", to: "3rd", runner: "A" }] }),
      play({ action: "passed ball", pitcher: "Clay Holmes", runners: [{ from: "3rd", to: "home", runner: "A" }] }),
    ]);
    expect(pitchingLines(log)[0]).toMatchObject({ r: 1, er: 0 });
  });

  it("treats every run after an error would have ended the inning as unearned", () => {
    // two outs, then an error that should have been the third
    const log = playGame([
      holmes.out("A"),
      holmes.out("B"),
      reachedOnError("C"),
      holmes.homer("D", [{ from: "1st", to: "home", runner: "C" }]),
    ]);
    expect(pitchingLines(log)[0]).toMatchObject({ r: 2, er: 0 });
  });

  it("starts each inning clean", () => {
    const log = playGame([holmes.out("A"), holmes.out("B"), reachedOnError("C"), holmes.out("D"), holmes.homer("E")]);
    // the home run comes in the bottom half against the other team's pitcher
    expect(pitchingLines(log).find((l) => l.team === "away")).toMatchObject({ r: 1, er: 1 });
  });
});

describe("ERA", () => {
  it.each([
    [3, 27, "3.00"],
    [1, 3, "9.00"],
    [2, 17, "3.18"],
    [0, 20, "0.00"],
    [0, 0, "-.--"],
    [2, 0, "INF"],
  ])("%i earned runs in %i outs is %s", (er, outs, expected) => {
    expect(era(er, outs)).toBe(expected);
  });

  it("comes from the pitcher's own earned runs and outs", () => {
    const holmes = by("Clay Holmes");
    const log = playGame([holmes.single("A"), holmes.homer("B", [{ from: "1st", to: "home", runner: "A" }]), holmes.out("C"), holmes.out("D"), holmes.out("E")]);
    const line = pitchingLines(log)[0];
    expect(era(line.er, line.outs)).toBe("18.00");
  });
});

describe("pitcher warnings", () => {
  it("warns at 75 pitches and more firmly at 100", () => {
    expect(pitcherAlerts(74, 0)).toEqual([]);
    expect(pitcherAlerts(75, 0)).toEqual([{ level: "watch", text: "75+ pitches" }]);
    expect(pitcherAlerts(99, 0)).toEqual([{ level: "watch", text: "75+ pitches" }]);
    expect(pitcherAlerts(100, 0)).toEqual([{ level: "high", text: "100+ pitches" }]);
    expect(pitcherAlerts(131, 0)).toEqual([{ level: "high", text: "100+ pitches" }]);
  });

  it("warns once the order comes around a third time", () => {
    expect(pitcherAlerts(10, 17)).toEqual([]);
    // the 19th batter is the leadoff man's third look
    expect(pitcherAlerts(10, 18)).toEqual([{ level: "watch", text: "3rd time through the order" }]);
    expect(pitcherAlerts(10, 27)).toEqual([{ level: "high", text: "4th time through the order" }]);
  });

  it("says when a pitch count has just reached a mark, once", () => {
    expect(crossedMark(74, 75)).toBe(75);
    expect(crossedMark(75, 76)).toBeNull();
    expect(crossedMark(99, 100)).toBe(100);
    // tapping the counter can jump past both
    expect(crossedMark(70, 101)).toBe(100);
    expect(crossedMark(100, 99)).toBeNull();
  });
});
