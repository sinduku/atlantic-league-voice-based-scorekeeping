import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Scoreboard } from "@/components/Scoreboard";
import { LineScore } from "@/components/LineScore";
import { SprayChart } from "@/components/SprayChart";
import { Scorecard } from "@/components/Scorecard";
import { BoxScore } from "@/components/BoxScore";
import { battingTeam, inningLabel, type Team } from "@/lib/boxScore";
import { challengeLabel } from "@/lib/challenges";
import { loadSharedGame, type SharedGame as Game } from "@/lib/sharedGame";
import { REGULATION_INNINGS } from "@/types/game";

// how often an open game checks for new plays
export const REFRESH_MS = 15_000;

// A game anyone with the link can follow, read only: the scoreboard, line
// score, spray chart, scorecard, box score and play-by-play, kept up to date
// while the game is going.
const SharedGame = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const innings = Math.min(30, Math.max(1, Number(params.get("innings")) || REGULATION_INNINGS));
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState<{ reason: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tab, setTab] = useState("spray");
  const [cardTeam, setCardTeam] = useState<Team>("away");
  const [hovered, setHovered] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadSharedGame(id ?? "", innings);
    setLoading(false);
    if ("game" in result) {
      setGame(result.game);
      setError(null);
      setUpdatedAt(new Date());
    } else {
      // a refresh that fails keeps showing what was already loaded
      setError({ reason: result.reason, message: result.message });
    }
  }, [id, innings]);

  useEffect(() => {
    load();
  }, [load]);

  const over = !!game?.state.final;
  // keep checking for new plays while the game is going and the page is in view
  useEffect(() => {
    if (over || error?.reason === "not-found") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, over, error?.reason]);

  const batting = game ? battingTeam(game.state.half) : "away";
  useEffect(() => setCardTeam(batting), [batting]);

  const header = (
    <header className="shrink-0 border-b bg-primary text-primary-foreground">
      <div className="px-3 py-2 lg:px-4 flex flex-wrap items-center gap-3">
        <div className="w-7 h-7 rounded-full bg-accent flex items-center justify-center text-accent-foreground font-bold text-sm">⚾</div>
        <div className="leading-tight flex-1 min-w-0">
          <h1 className="text-base font-bold tracking-tight truncate">
            {game ? `${game.teamNames.away} at ${game.teamNames.home}` : "Voice Scorekeeper"}
          </h1>
          <p className="text-[11px] opacity-75">
            {game ? new Date(game.startedAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Shared game"} · read only
          </p>
        </div>
        {game && (
          <span className="text-[11px] opacity-80" aria-live="polite">
            {over ? "Final" : "Live"}
            {updatedAt ? ` · updated ${updatedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : ""}
          </span>
        )}
        <Button size="sm" variant="secondary" onClick={load} disabled={loading} aria-label="Refresh">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span className="ml-1 hidden sm:inline">Refresh</span>
        </Button>
        <Button size="sm" variant="secondary" asChild>
          <Link to="/">Score a game</Link>
        </Button>
      </div>
    </header>
  );

  if (!game) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        {header}
        <main className="flex-1 flex items-center justify-center p-6 text-center">
          {loading ? (
            <p className="text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading the game…
            </p>
          ) : (
            <div className="space-y-2 max-w-md">
              <p className="font-semibold">{error?.reason === "not-found" ? "Game not found" : "Couldn't load this game"}</p>
              <p className="text-sm text-muted-foreground">{error?.message}</p>
              {error?.reason !== "not-found" && (
                <Button size="sm" onClick={load}>
                  Try again
                </Button>
              )}
            </div>
          )}
        </main>
      </div>
    );
  }

  const plays = game.log.map((e) => e.play);
  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-background lg:overflow-hidden">
      {header}
      {error && (
        <p className="shrink-0 bg-destructive/10 text-destructive text-xs px-4 py-1.5" role="status">
          Couldn't refresh: {error.message}. Showing the last plays loaded.
        </p>
      )}
      <main className="flex-1 min-h-0 grid grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)]">
        <section className="min-h-0 flex flex-col gap-3" aria-label="The game">
          <div className="grid gap-3 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <Scoreboard state={game.state} teamNames={game.teamNames} showCount={false} />
            <LineScore log={game.log} state={game.state} teamNames={game.teamNames} innings={innings} />
          </div>
          <Tabs value={tab} onValueChange={setTab} className="flex-1 min-h-0 flex flex-col bg-card border rounded-xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <TabsList className="h-8">
                <TabsTrigger value="spray" className="text-xs">Spray chart</TabsTrigger>
                <TabsTrigger value="scorecard" className="text-xs">Scorecard</TabsTrigger>
                <TabsTrigger value="box" className="text-xs">Box score</TabsTrigger>
              </TabsList>
              {tab === "scorecard" && (
                <div className="flex rounded-md border overflow-hidden text-xs" role="group" aria-label="Scorecard for">
                  {(["away", "home"] as Team[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => setCardTeam(t)}
                      className={`px-2.5 py-1 max-w-[9rem] truncate ${cardTeam === t ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                      aria-pressed={cardTeam === t}
                    >
                      {game.teamNames[t]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <TabsContent value="spray" className="mt-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden">
              <SprayChart
                plays={plays}
                teamNames={game.teamNames}
                batting={batting}
                highlight={hovered}
                runners={over ? undefined : game.state.runners}
                className="max-w-xl lg:max-h-[calc(100vh-20rem)]"
                bare
              />
            </TabsContent>
            <TabsContent value="scorecard" className="mt-0 flex-1 min-h-0 overflow-auto data-[state=inactive]:hidden">
              <Scorecard log={game.log} state={game.state} team={cardTeam} innings={innings} highlight={hovered} onHighlight={setHovered} />
            </TabsContent>
            <TabsContent value="box" className="mt-0 flex-1 min-h-0 overflow-auto data-[state=inactive]:hidden">
              <BoxScore log={game.log} teamNames={game.teamNames} first={batting} />
            </TabsContent>
          </Tabs>
        </section>

        <section className="min-h-0 flex flex-col bg-card border rounded-xl p-3" aria-label="Play-by-play">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Play-by-play ({game.log.length})</h2>
          {game.skipped > 0 && <p className="text-xs text-muted-foreground mb-2">{game.skipped} saved plays couldn't be read and are left out.</p>}
          {game.log.length === 0 ? (
            <p className="text-sm text-muted-foreground">No plays yet. This page updates by itself once the game starts.</p>
          ) : (
            <ol className="space-y-1.5 flex-1 min-h-0 overflow-y-auto pr-1" reversed>
              {[...game.log].reverse().map(({ play, before, after }, i) => {
                const index = game.log.length - 1 - i;
                const team = battingTeam(before.half);
                const runs = after.score[team] - before.score[team];
                return (
                  <li
                    key={index}
                    onMouseEnter={() => setHovered(index)}
                    onMouseLeave={() => setHovered((h) => (h === index ? null : h))}
                    className={`rounded-lg px-2.5 py-2 text-sm flex items-start gap-2 ${hovered === index ? "bg-amber-100" : "bg-muted"}`}
                  >
                    <span className="shrink-0 w-9 text-xs text-muted-foreground tabular-nums leading-tight pt-0.5">
                      <span className="block">#{index + 1}</span>
                      {inningLabel(before)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] bg-primary text-primary-foreground rounded px-1.5 py-0.5 uppercase font-bold">{play.action}</span>
                        {runs > 0 && (
                          <span className="text-xs text-accent font-bold">
                            +{runs} {runs === 1 ? "run" : "runs"}
                          </span>
                        )}
                      </span>
                      <span className="block leading-snug mt-0.5">{play.description}</span>
                      {play.pitches && play.pitches.length > 0 && (
                        <span className="block text-xs text-muted-foreground font-mono tracking-wider">
                          {play.count ? `${play.count} · ` : ""}
                          {play.pitches.join(" ")}
                        </span>
                      )}
                      {play.challenge && <span className="block text-[11px] text-amber-800 mt-0.5">⚑ {challengeLabel(play.challenge, game.teamNames)}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </main>
    </div>
  );
};

export default SharedGame;
