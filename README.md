# Voice Scorekeeper ⚾

A real-time baseball scorekeeping app with voice-powered play logging. Built for the Atlantic League.

**Live:** https://sinduku.github.io/atlantic-league-voice-based-scorekeeping/ — open it in
Chrome or Edge, since speech recognition depends on the browser.

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`, which installs, runs both test
suites, builds, and publishes to GitHub Pages. A failing test stops the deploy.

GitHub Pages only serves static files and cannot keep the AI key secret, so the live site
does not use the Express server. It parses plays through the `parse-play` Supabase edge
function instead, which holds the key on Supabase's side. The function carries a copy of
the server's prompt (`npm run sync:prompt` in `server/` refreshes it, and a test fails if
it falls behind). Replies from either backend are cleaned up in the browser by
`src/lib/normalizePlay.ts` before anything is shown: actions like "double play" are mapped
to ones the scoreboard understands, bases and fielders are reduced to plain values, and
the spray chart zone is worked out from where the ball went.

Changes to the edge function only reach the live site once deployed.
`.github/workflows/deploy-edge-function.yml` does that whenever anything under
`supabase/functions/` changes on `main`, and can also be run by hand from the Actions tab.
It tests first, deploys, then sends one real play to the live function to confirm it works.
It needs a Supabase access token saved as the `SUPABASE_ACCESS_TOKEN` repository secret.
Add a free Groq key as the `GROQ_API_KEY` repository secret too and the workflow passes it
to the function, which then parses with Groq (well under a second) instead of the slower
Lovable gateway.

To deploy by hand instead:

```bash
supabase functions deploy parse-play
# optional, fastest: parse with Groq's free tier instead of the Lovable gateway
supabase secrets set GROQ_API_KEY=gsk-your-key
```

The Express server is still what `npm run dev` talks to locally.

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, shadcn/ui
- **Backend:** Node.js + Express (self-hosted)
- **AI:** Any OpenAI-compatible API (OpenAI, Ollama, Groq, Together, etc.)

## Quick Start

### 1. Start the backend

```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env` and add your API key. The example is set up for
[Groq](https://console.groq.com/keys), which is free (no card) and the fastest option:

```env
OPENAI_API_KEY=gsk-your-groq-key
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=llama-3.3-70b-versatile
AI_FALLBACK_MODEL=llama-3.1-8b-instant
PORT=3001
```

OpenAI, Gemini and Ollama settings are listed in `server/.env.example`.

Then start it:

```bash
npm start
```

### 2. Start the frontend

In a new terminal:

```bash
npm install
npm run dev
```

The app will be running at `http://localhost:8080` and will call the backend at `http://localhost:3001`.

Run `npm run dev` from the repo root, not from `server/` (there it starts the backend).

## Using Ollama (Free, Fully Local)

If you don't want to pay for an API key, you can use [Ollama](https://ollama.ai) to run models locally:

1. Install Ollama from https://ollama.ai
2. Pull a model: `ollama pull llama3`
3. Set your `server/.env`:

```env
OPENAI_API_KEY=not-needed
AI_BASE_URL=http://localhost:11434/v1
AI_MODEL=llama3
```

## How a play gets scored, and why it's fast

1. **Speech.** Chrome's built-in recognizer transcribes as you talk. With "Send
   automatically when I stop talking" on, the play is sent one second after you pause,
   so there's no button to tap. Turn it off to tap the button yourself.
2. **Names.** `src/lib/correctNames.ts` fixes player names the recognizer gets wrong
   ("ronald acuna" -> "Ronald Acuña", "guerero" -> "Guerrero") by matching against the
   player list in `src/data/players.json`, ignoring accents and allowing for
   sound-alike spellings. Baseball words are never treated as names.
3. **Shorthand, no AI.** `src/lib/shorthand.ts` scores plain shorthand in the browser in
   about a millisecond: "6-3", "6-4-3 double play", "E5", "F8", "L7", "P4", "U3",
   "K looking", "rung up", "ball four", "HBP". Anything longer goes to the AI.
4. **AI.** The server sends a short prompt (~900 tokens) and asks for JSON only, leaving
   out keys it can't tell, which roughly halves the reply. On Groq this takes well
   under a second. The browser also sends who is batting and pitching and the players
   named so far (`src/lib/parseContext.ts`), so names come back spelled the same way
   each time. If a reply isn't a usable play the model gets one retry with the problem
   explained, and if the main model is rate limited, down or too slow the fallback
   model answers, all inside `AI_TIMEOUT_MS`.
5. **Check.** `src/lib/checkPlay.ts` compares the play against the bases. A runner
   moved off an empty base, or outs that don't add up, are listed above the play
   and drop it to low confidence.
6. **Ask.** `src/lib/clarify.ts` works out what the words left open and asks rather
   than guessing, one question at a time, and Confirm stays locked until it's
   answered. It asks only when the rules and the situation leave more than one
   legal outcome:
   - where a runner the words didn't mention ended up on a hit or an error
   - whether a grounder with a man on first was a double play, a force at second
     or an out at first
   - whether runners tagged up on a fly ball or line drive caught in the outfield
     (a run makes it a sacrifice fly)
   - who stole, who was caught stealing or picked off, or who moved up on a wild
     pitch, when more than one runner could have
   - where a runner who wasn't forced ended up on a sacrifice bunt
   - who made an error, who batted if there's no lineup, and (optionally) where a
     hit went
   - which play it was, when the AI says the words fit more than one

   A triple, a walk, a pop up, or anything with two outs that ends the inning never
   asks. Answer by tapping, by pressing the option's number, or by saying or typing
   it ("he scored", "third", "held", "double play", "yes"). Each option lists only
   legal outcomes given the forces and the runners already settled, and once
   anything is answered, the play's description is rewritten from the answers so
   the log and exports never repeat a guess.

The live parser is told the same game context as the local server: teams, pitcher,
players named so far, and the batter due up, so "he singles" has a name.

The review card shows which path scored the play and how long it took. The server
logs the model time and token counts for every play, each line tagged with a request
id that is also sent back to the browser (it's printed in the console when a play
fails), so a failed play can be found in the log. `GET /api/health?deep=1` also checks
the AI provider accepts the key, for a host's health check.

### Runners can't share a base

Before a play is shown for review, `withForcedRunners` in `src/types/game.ts` fills in
any runner the play forgot to move but who has to move: the man on first when the batter
walks or singles, and so on up the bases, with the forced-in run and its rbi. A home run
brings in everyone on base whether the play lists them or not. The AI often sends only
the batter for "Soto walks", which used to leave runners vanishing and runs uncounted.

### Stress test

`src/lib/stress.test.ts` plays 500 random games (about 40,000 plays, a mix of shorthand
and the incomplete plays the AI sends) through the same steps as the page, answering
whatever the app asks at random, and checks after every play that no runner disappears
or stands on two bases, the outs and score add up, and that the line score, batting runs,
runs charged to pitchers, the scorecard and a replay of the whole log all agree. It runs
with the rest of the tests in a few seconds.

### Player names

```bash
npm run players:fetch          # this season and last
npm run players:fetch 2026     # one season
```

This pulls every MLB player and the Atlantic League rosters from the MLB Stats API
(statsapi.mlb.com, which carries the Atlantic League as a partner league). If that is
unreachable it falls back to the Chadwick Bureau register for MLB names only. Behind a
proxy, run it with `NODE_USE_ENV_PROXY=1`. Players it misses can be added one per line
in `src/data/extra-players.txt`.

## Features

- 🎙️ Voice-to-play transcription via browser microphone, sent automatically when you pause
- ⌨️ Type a play instead when the mic or the room won't cooperate
- ⚡ Plain shorthand ("6-3", "F8", "K looking") scored instantly in the browser
- 🤖 AI-powered play parsing (batter, action, runners, RBIs) for everything else
- ✅ Every play checked against the bases before you confirm it (Enter confirms, Esc rejects)
- ❓ When the words leave a play open (did the runner score? double play or fielder's
  choice?), the app asks instead of guessing, and you can answer by voice
- 📊 Live scoreboard and line score (runs by inning, R / H / E / LOB) with your team names
- 🧾 Every kind of play a scorer needs: line outs and pop outs apart from fly outs,
  sacrifice bunts (a plate appearance, not an at bat), and caught stealing and pickoffs
  (an out that isn't the batter's, so he stays up). "L7", "P4", "CS 2-6" and "picked
  off" are scored as shorthand when there's only one runner it could be
- 🏁 The game ends itself: after the top of the last inning if the home team leads,
  after any later half-inning with a leader, or on a walk-off, where only the winning
  run counts unless it was a home run. Nine innings, or seven for the second game of a
  doubleheader; a finished game takes no new plays
- 🎾 Pitch by pitch: log every ball, called or swinging strike, foul and foul tip with
  the buttons, the B / C / S / F / T keys, or by saying it ("ball", "strike looking",
  "foul"). The count shows on the scoreboard, ball four or strike three puts the walk
  or strikeout up for review on its own, and the play that ends the at bat keeps the
  whole sequence and the count it ended on (in the log, the CSV and the PDF). Pitch
  counts and strikes for each pitcher come from the logged pitches
- 🎯 Spray chart placed where the play-by-play says the ball went: outs where the
  fielder who made them stands, singles through the infield on the outfield grass,
  bunts in front of the plate, doubles in the gaps and corners, triples at the wall.
  Each dot names its play number, and pointing at a play in the log lights it up.
  Filled dots are hits, hollow are outs
- 👥 The spray chart, the scorecard and the lineup card show the team at bat, and switch
  when the side changes
- 🖥️ Everything on one screen on a laptop (1280 x 800 and up): scoring on the left, the
  line score with the spray chart or scorecard in the middle, the play-by-play and
  lineups on the right. Each column scrolls on its own if it has to; the page doesn't.
  Confirm and Reject stay in view however long the play under review gets
- 🏃 Runners on base shown on the spray chart with their names, and pointing at a play
  in the log draws its runners' paths along the base paths (green scored, red put out)
- ✋ Drag a dot on the spray chart to where the ball really went. The play keeps the
  spot, its location in the log changes to match ("deep left-center gap"), and the PDF
  uses it too. Double-click a moved dot to put it back
- 📒 Scorecard view, like a paper scorebook: a box per batter per inning with the result
  in scorebook notation (1B, 6-3, F8, ꓘ), the bases he went on to reach drawn in, how he
  moved later (SB, WP), the out he made, and a filled diamond when he scored. Batting
  around adds a column; runs and hits by inning at the bottom
- 🚩 Challenges: flag any play with which team challenged and whether the call stood or
  was overturned. An overturned call goes straight to scoring the play again; each
  team's challenges are counted, and they show in the CSV and PDF
- 📋 Lineups for both teams: the batter due up and the pitcher are filled in on every play,
  shorthand included, and a batter out of turn or missing from the lineup is flagged.
  Pinch hitters and pitching changes keep each slot's history
- ⚾ Pitching lines (IP, BF, H, R, ER, ERA, BB, K, HR, pitches and strikes), with a tap counter
  for pitches nobody called. A run is
  charged to the pitcher who put that runner on base, even after a pitching change.
  Earned runs leave out runners who reached on an error, runs that score on an error or
  a passed ball, and every run after errors cost the defense its third out. Errors made
  on some other play (a single plus a throwing error) aren't logged, so an official
  scorer may differ
- ↩️ Undo the last confirmed play, or edit or remove any earlier one. Say or type the
  play again and the whole game is played back from there, so the score, outs, bases
  and innings after it follow. Later plays that no longer fit (a runner moved off a
  base that's now empty) are listed with a Fix button rather than rewritten
- 💾 The game in progress survives a page refresh (Reset starts a new one)
- 📄 Export a PDF game report: line score, spray charts for both teams, batting lines
  and the full play-by-play
- 📑 Export CSVs of the play-by-play, batting and pitching stats for Excel or Google Sheets
- 💾 Save the whole game as one JSON file (Export, Game file) and open it again later or on
  another device (Open). The score, outs and bases are worked out again from the plays,
  so a file can't carry a score its plays don't add up to; a damaged or wrong file is
  refused, and opening over a game in progress asks first
- 🔗 Share: copies a read-only link to the game (`/game/<id>`). Anyone with it sees the
  scoreboard, line score, spray chart, scorecard, box score and play-by-play, updated
  every 15 seconds while the game is on. It reads the plays saved to Supabase, so it
  works once the first play is saved; a seven-inning game's link carries `?innings=7`
- 📊 Box score tab: batting and pitching lines for both teams as the game goes
- 🗣️ Hands-free commands: with a play up for review say "confirm" ("yes", "looks good")
  or "reject" ("no", "scratch that"); with nothing up, "undo" or "scratch that" takes back
  the last pitch or play, and "undo pitch" / "undo play" say which. While the app is
  asking about the play, "yes" and "no" stay answers to its question, and only "reject"
  or "cancel" are commands. A command has to be the whole phrase, so "okay, he singles"
  is still a play (`src/lib/voiceCommands.ts`)
- 🚨 Pitch count warnings on the scoreboard and lineup card at 75 and 100 pitches and when
  a pitcher faces the order a third time, with a one-time alert as each mark is reached

## Database (Supabase)

Confirmed plays are saved to the `games` and `plays` tables. Scoring still works
if the database is unreachable — saving happens behind the live scoreboard and a
failure only shows a note under the scoreboard.

| Table | Columns |
|---|---|
| `games` | `id`, `created_at`, `updated_at`, `home_team`, `away_team`, `user_id` |
| `plays` | `id`, `game_id`, `created_at`, `play_index`, `data`, `user_id` |

`plays.data` holds the whole validated play as JSON, and `play_index` keeps the
log in order.

### One-time setup

These tables ship with Row Level Security enabled and no policies, so every write
is rejected until you add them. The app has no sign-in, so it writes as the
`anon` role. Run this once in the Supabase dashboard under **SQL Editor**:

```sql
-- plays are recorded without a signed-in user
alter table public.games alter column user_id drop not null;
alter table public.plays alter column user_id drop not null;

drop policy if exists "anon can insert games" on public.games;
drop policy if exists "anon can read games" on public.games;
drop policy if exists "anon can delete games" on public.games;
create policy "anon can insert games" on public.games for insert to anon with check (true);
create policy "anon can read games" on public.games for select to anon using (true);
create policy "anon can delete games" on public.games for delete to anon using (true);

drop policy if exists "anon can insert plays" on public.plays;
drop policy if exists "anon can read plays" on public.plays;
drop policy if exists "anon can delete plays" on public.plays;
create policy "anon can insert plays" on public.plays for insert to anon with check (true);
create policy "anon can read plays" on public.plays for select to anon using (true);
create policy "anon can delete plays" on public.plays for delete to anon using (true);
```

These policies let anyone holding the publishable key read and write the tables,
which is fine for a demo. Add authentication and scope the policies to
`auth.uid() = user_id` before using this with real data.

### Verifying it works

```bash
npm run check:supabase
```

It writes a game and a play, reads them back, deletes them, and prints what
failed if anything did.

### Moving to a different Supabase project

The project is named in two files only, `.env` and `supabase/config.toml`; both
workflows read it from there.

1. In the new project's SQL Editor, run
   `supabase/migrations/20261028000000_games_and_plays.sql`. It creates both tables and
   the access rules in one go.
2. Put the new project's URL and publishable key in `.env`, and its project ID (the
   part of the URL before `.supabase.co`) in `supabase/config.toml`.
3. Add the `SUPABASE_ACCESS_TOKEN` and `GROQ_API_KEY` repository secrets. The Groq key
   is required here: the Lovable AI key only exists in projects created by Lovable.
4. Run **Deploy Supabase edge function** from the Actions tab, then push. The site
   redeploys pointing at the new project.

## Scorekeeping shorthand

Scorekeepers do not speak in full sentences. They say "6-4-3", "E5", "F8",
"K looking", "rung up", "twin killing". Plain shorthand is scored in the browser
(see above). For everything else, `server/phrasings.js` teaches the model the
vocabulary: position numbers, abbreviations (BB, HBP, FC, SF, DP...), broadcast
slang (dinger, frozen rope, can of corn, punched out...), and worked
transcript-to-JSON examples, the first few of which go into the system prompt
built by `server/prompt.js`. After changing either file, run
`npm run sync:prompt` in `server/` so the live site gets the same prompt.

```js
"E5" -> { action: "error", fielders_involved: ["5"], field_zone: 6, ... }
```

Two numbering systems are in play and they are not the same:

- **Position numbers** (`fielders_involved`): 1 pitcher, 2 catcher, 3 first, 4 second,
  5 third, 6 shortstop, 7 left, 8 center, 9 right.
- **Spray chart zones** (`field_zone`): where the ball landed, 1 left field line
  through 9 infield. These must match `ZONE_DIRECTIONS` in
  `src/lib/sprayGeometry.ts`, which places the dot.
  A test fails if the two drift apart.

The model is never shown spray chart zone numbers: the browser works the zone out
from `hit_location`, so `field_zone` in the examples is only there for the tests.

Adding a phrasing means adding one entry to `EXAMPLES`. Run the tests after:

```bash
cd server; npm test
```

Every example is checked against the real validator, and the RBI and out counts
are cross-checked against the runner movements.

## Configuration

| Env Variable | Where | Description |
|---|---|---|
| `OPENAI_API_KEY` | `server/.env` | Your AI provider API key |
| `AI_BASE_URL` | `server/.env` | API endpoint URL |
| `AI_MODEL` | `server/.env` | Model name |
| `PORT` | `server/.env` | Backend port (default: 3001) |
| `AI_FALLBACK_MODEL` | `server/.env` | Model tried once when the main one is rate limited, down or slow |
| `AI_JSON_MODE` | `server/.env` | Ask the provider for guaranteed JSON (default: `true`) |
| `AI_REASONING_EFFORT` | `server/.env` | For reasoning models only, e.g. `minimal` or `low` |
| `AI_TIMEOUT_MS` | `server/.env` | Give up on the AI after this long (default: 8000) |
| `FEWSHOT_EXAMPLES` | `server/.env` | Worked examples added to the prompt (default: 4, `0` disables) |
| `VITE_API_URL` | Frontend `.env` | Backend URL (default: `http://localhost:3001`) |
| `VITE_PARSE_URL` | Build env | Full parse endpoint, overrides `VITE_API_URL` (the deploy sets it to the edge function) |
| `BASE_PATH` | Build env | Path the site is served from (the deploy sets `/<repo-name>/`) |
