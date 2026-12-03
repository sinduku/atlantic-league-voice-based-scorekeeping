// Hands-free commands: the scorer can say "confirm", "reject" or "undo"
// instead of reaching for the keyboard. What a phrase means depends on what is
// on screen:
//   - a question about the play is open: "yes" and "no" are answers to it
//     ("did he tag up?"), so only an explicit "reject" or "cancel" is a command
//   - a play is up for review: "confirm", "yes", "looks good" confirm it;
//     "reject", "no", "scratch that" reject it
//   - nothing is up: "undo" or "scratch that" takes back whatever was entered
//     last, a pitch or a play; "undo pitch" and "undo play" say which
// A command has to be the whole thing said, so "okay, he singles" is a play,
// not a confirmation.

export type VoiceCommand = "confirm" | "reject" | "undo-last" | "undo-pitch" | "undo-play";
export type CommandMode = "question" | "review" | "idle";

export function normalizeCommand(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\b(uh|um|please|hey|okay so|alright so)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CONFIRM = [
  "confirm", "confirm it", "confirm that", "confirm play", "confirm the play", "confirmed",
  "yes", "yeah", "yep", "yup", "correct", "that's correct", "that's right", "right",
  "looks good", "looks right", "good", "sounds good", "accept", "accept it", "save", "save it", "save that", "ok", "okay",
];
const REJECT = [
  "reject", "reject it", "reject that", "reject play", "reject the play",
  "no", "nope", "wrong", "that's wrong", "not right", "cancel", "cancel that", "cancel it", "cancel play",
  "scratch that", "never mind", "nevermind", "try again",
];
// with a question open, "no" may be its answer, so only these reject
const REJECT_DURING_QUESTION = ["reject", "reject it", "reject that", "reject play", "reject the play", "cancel", "cancel that", "cancel it", "cancel play"];
const UNDO_LAST = ["undo", "undo that", "undo it", "scratch that", "take that back", "take it back", "go back"];
const UNDO_PITCH = ["undo pitch", "undo the pitch", "undo last pitch", "undo the last pitch", "undo that pitch", "scratch that pitch", "take back the pitch", "take back that pitch", "take back the last pitch"];
const UNDO_PLAY = ["undo play", "undo the play", "undo last play", "undo the last play", "undo that play", "scratch that play", "take back the play", "take back that play", "take back the last play", "remove last play", "remove the last play"];

export function parseVoiceCommand(text: string, mode: CommandMode): VoiceCommand | null {
  const said = normalizeCommand(text);
  if (!said) return null;
  if (mode === "question") return REJECT_DURING_QUESTION.includes(said) ? "reject" : null;
  if (mode === "review") {
    if (CONFIRM.includes(said)) return "confirm";
    if (REJECT.includes(said)) return "reject";
    return null;
  }
  if (UNDO_PITCH.includes(said)) return "undo-pitch";
  if (UNDO_PLAY.includes(said)) return "undo-play";
  if (UNDO_LAST.includes(said)) return "undo-last";
  return null;
}
