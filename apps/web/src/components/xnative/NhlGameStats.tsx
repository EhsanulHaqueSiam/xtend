import type { EngineBoxPlayer, EngineGame, EngineStatLine } from "@xtend/contracts";
import { useState } from "react";

import { GameInfo, Leaders, LineScore, StatComparison } from "./GameDetail";

type Side = "away" | "home";
type Column = readonly [label: string, key: string, format?: (value: number | string) => string];

const SKATER_COLUMNS: ReadonlyArray<Column> = [
  ["G", "goals"],
  ["A", "assists"],
  ["P", "points"],
  ["+/-", "plus_minus", (v) => (typeof v === "number" && v > 0 ? `+${v}` : String(v))],
  ["SOG", "shots"],
  ["SM", "missed_shots"],
  ["BLK", "blocked_shots"],
  ["PN", "penalties"],
  ["PIM", "penalty_minutes"],
  ["HIT", "hits"],
  ["TK", "takeaways"],
  ["GV", "giveaways"],
  ["SHFT", "shifts"],
  ["TOI", "time_on_ice"],
  ["FW", "faceoffs_won"],
  ["FL", "faceoffs_lost"],
  ["FO%", "faceoff_win_pct", (v) => (typeof v === "number" ? percent(v) : "–")],
];

const GOALIE_COLUMNS: ReadonlyArray<Column> = [
  ["SA", "shots_against"],
  ["GA", "goals_against"],
  ["SV", "saves"],
  ["SV%", "save_pct", (v) => (typeof v === "number" ? v.toFixed(3).replace(/^0/, "") : "–")],
  ["ESSV", "even_strength_saves"],
  ["PPSV", "powerplay_saves"],
  ["SHSV", "shorthanded_saves"],
  ["SOSA", "shootout_shots_against"],
  ["SOS", "shootout_saves"],
  ["TOI", "time_on_ice"],
];

const DEFENSE = new Set(["D", "LD", "RD"]);
const SIDES = ["away", "home"] as const;
const percent = (v: number) => `${(v * 100).toFixed(1)}%`;
const fraction = (n: number, d: number) => (d > 0 ? n / d : 0);

const number = (line: EngineStatLine | null | undefined, key: string) => {
  const value = line?.[key];
  return typeof value === "number" ? value : undefined;
};

function teamRows(game: EngineGame) {
  const a = game.boxScore?.away.team;
  const h = game.boxScore?.home.team;
  const count = (label: string, away: number | undefined, home: number | undefined) =>
    away === undefined || home === undefined
      ? []
      : [
          {
            label,
            away: String(away),
            home: String(home),
            share: away + home > 0 ? away / (away + home) : 0.5,
          },
        ];
  const pair = (
    label: string,
    key: string,
    attempts: string,
    format: (n: number, d: number) => string,
  ) => {
    const [an, ad, hn, hd] = [
      number(a, key),
      number(a, attempts),
      number(h, key),
      number(h, attempts),
    ];
    if (an === undefined || ad === undefined || hn === undefined || hd === undefined) return [];
    const away = fraction(an, ad);
    const home = fraction(hn, hd);
    return [
      {
        label,
        away: format(an, ad),
        home: format(hn, hd),
        share: away + home > 0 ? away / (away + home) : 0.5,
      },
    ];
  };
  return [
    ...count("Shots on Goal", game.away.shots, game.home.shots),
    ...count("Hits", number(a, "hits"), number(h, "hits")),
    ...pair("Face-off %", "faceoffs_won", "faceoffs", (n, d) => percent(fraction(n, d))),
    ...pair("Power Play", "powerplay_goals", "powerplays", (n, d) => `${n}/${d}`),
    ...(
      [
        ["Shorthanded Goals", "shorthanded_goals"],
        ["Penalties", "penalties"],
        ["Penalty Minutes", "penalty_minutes"],
        ["Blocked Shots", "blocked_shots"],
        ["Takeaways", "takeaways"],
        ["Giveaways", "giveaways"],
      ] as const
    ).flatMap(([label, key]) => count(label, number(a, key), number(h, key))),
  ];
}

function PlayerTable({
  name,
  groups,
  columns,
}: {
  readonly name: string;
  readonly groups: ReadonlyArray<readonly [label: string, players: ReadonlyArray<EngineBoxPlayer>]>;
  readonly columns: ReadonlyArray<Column>;
}) {
  const played = groups.filter(([, players]) => players.length > 0);
  if (played.length === 0) return null;
  return (
    <div role="region" aria-label={name} tabIndex={0} className="overflow-x-auto">
      <table aria-label={name} className="w-full border-collapse whitespace-nowrap">
        {played.map(([label, players]) => (
          <tbody key={label}>
            <tr className="border-t border-border text-[13px] text-muted-foreground">
              <th scope="rowgroup" className="px-4 py-2 text-left font-bold text-foreground">
                {label}
              </th>
              {columns.map(([label]) => (
                <th key={label} scope="col" className="px-2 py-2 text-right font-normal">
                  {label}
                </th>
              ))}
            </tr>
            {players.map((p) => (
              <tr key={p.playerId} className="border-t border-border">
                <th scope="row" className="px-4 py-2 text-left text-[15px] font-semibold">
                  {p.name}
                  {p.position ? (
                    <span className="font-normal text-muted-foreground">, {p.position}</span>
                  ) : null}
                </th>
                {columns.map(([label, key, format = String]) => {
                  const value = p.stats?.[key];
                  return (
                    <td
                      key={label}
                      className="px-2 py-2 text-right font-mono text-[13px] tabular-nums"
                    >
                      {value == null || value === "" ? "–" : format(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function BoxScore({ game }: { readonly game: EngineGame }) {
  const [side, setSide] = useState<Side>("away");
  const box = game.boxScore;
  if (
    box === null ||
    !SIDES.some((s) => [...box[s].players, ...(box[s].goalies ?? [])].some((p) => p.played))
  )
    return null;
  const skaters = box[side].players.filter((p) => p.played);
  const isDefense = (p: EngineBoxPlayer) => DEFENSE.has(p.position?.toUpperCase() ?? "");
  return (
    <section data-x="box-score" className="border-b border-border">
      <h3 className="px-4 pt-3 pb-2 text-[20px] font-extrabold">Box Score</h3>
      <div role="group" aria-label="Team" className="flex gap-2 px-4 pb-3">
        {SIDES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === side}
            className="cursor-pointer rounded-full border border-border px-4 py-1.5 text-[15px] font-bold hover:bg-white/[0.06] aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => setSide(s)}
          >
            {game[s].abbreviation ?? game[s].name}
          </button>
        ))}
      </div>
      <PlayerTable
        name="Skaters"
        groups={[
          ["Forwards", skaters.filter((p) => !isDefense(p))],
          ["Defense", skaters.filter(isDefense)],
        ]}
        columns={SKATER_COLUMNS}
      />
      <PlayerTable
        name="Goalies"
        groups={[["Goalies", (box[side].goalies ?? []).filter((p) => p.played)]]}
        columns={GOALIE_COLUMNS}
      />
    </section>
  );
}

export function NhlGameStats({ game }: { readonly game: EngineGame }) {
  return (
    <div data-x="game-stats">
      {game.lineScore?.length ? <LineScore game={game} /> : null}
      <StatComparison game={game} rows={teamRows(game)} title="Team stats" section="team-stats" />
      <BoxScore game={game} />
      <Leaders game={game} />
      <GameInfo game={game} />
    </div>
  );
}
