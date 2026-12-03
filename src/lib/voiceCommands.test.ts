import { describe, expect, it } from "vitest";
import { normalizeCommand, parseVoiceCommand } from "./voiceCommands";
import { matchAnswer, openQuestions } from "./clarify";
import { parsePitch } from "./pitches";
import { parseShorthand } from "./shorthand";
import { INITIAL_GAME_STATE, type Play } from "@/types/game";

describe("voice commands", () => {
  it.each([
    ["Confirm.", "confirm"],
    ["yes", "confirm"],
    ["Looks good!", "confirm"],
    ["uh, confirm it", "confirm"],
    ["That's right", "confirm"],
    ["reject", "reject"],
    ["No.", "reject"],
    ["Scratch that", "reject"],
    ["never mind", "reject"],
  ])("with a play up for review, %s means %s", (said, command) => {
    expect(parseVoiceCommand(said, "review")).toBe(command);
  });

  it.each([
    ["undo", "undo-last"],
    ["Scratch that.", "undo-last"],
    ["take that back", "undo-last"],
    ["undo pitch", "undo-pitch"],
    ["undo the last pitch", "undo-pitch"],
    ["undo play", "undo-play"],
    ["remove the last play", "undo-play"],
  ])("with nothing up, %s means %s", (said, command) => {
    expect(parseVoiceCommand(said, "idle")).toBe(command);
  });

  it("leaves yes and no to the question when one is open", () => {
    expect(parseVoiceCommand("yes", "question")).toBeNull();
    expect(parseVoiceCommand("no", "question")).toBeNull();
    expect(parseVoiceCommand("scratch that", "question")).toBeNull();
    expect(parseVoiceCommand("reject", "question")).toBe("reject");
    expect(parseVoiceCommand("cancel play", "question")).toBe("reject");
  });

  it("never mistakes a play or a pitch for a command", () => {
    for (const said of ["okay he singles", "yes he scored", "no outs", "6-3", "ball", "foul", "strike looking", "walk", "K", "Soto doubles to left", "undo the shift", "confirmed double to left"]) {
      for (const mode of ["review", "idle"] as const) expect(parseVoiceCommand(said, mode)).toBeNull();
    }
  });

  it("says nothing about confirming when nothing is up", () => {
    expect(parseVoiceCommand("confirm", "idle")).toBeNull();
    expect(parseVoiceCommand("yes", "idle")).toBeNull();
  });

  it("doesn't take any command word a scorer also uses for a pitch or a play", () => {
    for (const word of ["confirm", "yes", "no", "reject", "undo", "scratch that", "cancel", "looks good", "undo pitch"]) {
      expect(parsePitch(word)).toBeNull();
      expect(parseShorthand(word, INITIAL_GAME_STATE)).toBeNull();
    }
  });

  it("keeps question answers working: 'yes' still answers a tag-up question", () => {
    const fly: Play = { action: "fly out", description: "", runners: [{ from: "home", to: "out" }], rbi: 0, outs_recorded: 1, fielders_involved: ["8"], hit_location: "center field", confidence: "high" };
    const state = { ...INITIAL_GAME_STATE, runners: { first: null, second: null, third: "Rios" } };
    const [q] = openQuestions(fly, { state, transcript: "F8", resolved: [] });
    expect(parseVoiceCommand("yes", "question")).toBeNull();
    expect(matchAnswer(q, "yes")?.id).toBe("home");
  });

  it("cleans up what the recognizer adds", () => {
    expect(normalizeCommand("  Uh, CONFIRM!! ")).toBe("confirm");
    expect(normalizeCommand("That’s right.")).toBe("that's right");
  });
});
