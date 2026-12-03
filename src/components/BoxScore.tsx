import { useMemo } from "react";
import { battingLines, type LoggedPlay, type Team } from "@/lib/boxScore";
import { average } from "@/lib/exportCsv";
import { era, inningsPitched, pitchingLines } from "@/lib/pitching";

interface BoxScoreProps {
  log: LoggedPlay[];
  teamNames: Record<Team, string>;
  // pitches tapped on the counter, keyed by pitcherKey
  pitchCounts?: Record<string, number>;
  // the side at bat goes first
  first?: Team;
}

const th = "px-1.5 py-1 text-right font-medium text-muted-foreground";
const td = "px-1.5 py-1 text-right tabular-nums";

// The box score as it stands: batting and pitching lines for both teams, the
// same numbers the PDF and CSV exports print.
export function BoxScore({ log, teamNames, pitchCounts = {}, first = "away" }: BoxScoreProps) {
  const batting = useMemo(() => battingLines(log), [log]);
  const pitching = useMemo(() => pitchingLines(log, pitchCounts), [log, pitchCounts]);
  const teams: Team[] = first === "away" ? ["away", "home"] : ["home", "away"];

  if (!log.length) return <p className="text-sm text-muted-foreground p-2">The box score fills in as plays are confirmed.</p>;

  return (
    <div className="space-y-5 text-xs">
      {teams.map((team) => {
        const bats = batting.filter((b) => b.team === team);
        const arms = pitching.filter((p) => p.team === team);
        const total = bats.reduce(
          (t, b) => ({ ab: t.ab + b.ab, r: t.r + b.r, h: t.h + b.h, rbi: t.rbi + b.rbi, bb: t.bb + b.bb, k: t.k + b.k, hr: t.hr + b.hr }),
          { ab: 0, r: 0, h: 0, rbi: 0, bb: 0, k: 0, hr: 0 }
        );
        return (
          <section key={team} aria-label={`${teamNames[team]} box score`} className="space-y-2">
            <h3 className="text-sm font-bold">{teamNames[team]}</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b">
                    <th className={`${th} text-left`}>Batting</th>
                    {["AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "K", "AVG"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bats.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-1.5 py-1 text-muted-foreground">
                        Hasn't batted yet
                      </td>
                    </tr>
                  ) : (
                    bats.map((b) => (
                      <tr key={b.name} className="border-b border-border/50">
                        <td className="px-1.5 py-1 font-medium truncate max-w-[10rem]">{b.name}</td>
                        {[b.ab, b.r, b.h, b.doubles, b.triples, b.hr, b.rbi, b.bb, b.k].map((v, i) => (
                          <td key={i} className={td}>
                            {v}
                          </td>
                        ))}
                        <td className={td}>{average(b.h, b.ab)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {bats.length > 0 && (
                  <tfoot>
                    <tr className="font-semibold">
                      <td className="px-1.5 py-1">Totals</td>
                      {[total.ab, total.r, total.h, "", "", total.hr, total.rbi, total.bb, total.k].map((v, i) => (
                        <td key={i} className={td}>
                          {v}
                        </td>
                      ))}
                      <td className={td}>{average(total.h, total.ab)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {arms.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b">
                      <th className={`${th} text-left`}>Pitching</th>
                      {["IP", "H", "R", "ER", "BB", "K", "HR", "P-S", "ERA"].map((h) => (
                        <th key={h} className={th}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {arms.map((p) => (
                      <tr key={p.name} className="border-b border-border/50">
                        <td className="px-1.5 py-1 font-medium truncate max-w-[10rem]">{p.name}</td>
                        <td className={td}>{inningsPitched(p.outs)}</td>
                        {[p.h, p.r, p.er, p.bb, p.k, p.hr].map((v, i) => (
                          <td key={i} className={td}>
                            {v}
                          </td>
                        ))}
                        <td className={td}>{p.pitches == null ? "–" : p.strikes == null ? p.pitches : `${p.pitches}-${p.strikes}`}</td>
                        <td className={td}>{era(p.er, p.outs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
