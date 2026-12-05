import type {
  EngineGame,
  EngineMlbBoxPlayer,
  EngineMlbDecision,
  EngineStatLine,
} from "@xtend/contracts";
import { useState } from "react";

import { GameInfo, LineScore, StatComparison } from "./GameDetail";

const SIDES = ["away", "home"] as const;
type Side = (typeof SIDES)[number];
type Column = readonly [
  label: string,
  stat: string | ((stats: EngineStatLine) => string | number | null),
];

function pair(stats: EngineStatLine, a: string, b: string, separator: string) {
  return stats[a] == null || stats[b] == null ? null : `${stats[a]}${separator}${stats[b]}`;
}

const BATTERS: ReadonlyArray<Column> = [
  ["H/AB", (s) => pair(s, "hits", "at_bats", "/")],
  ["RBI", "rbi"],
  ["R", "runs"],
  ["K", "strikeouts"],
  ["BB", "walks"],
  ["HR", "home_runs"],
  [
    "XBH",
    (s) => {
      const extraBases = [s.doubles, s.triples, s.home_runs].filter((n) => typeof n === "number");
      return extraBases.length === 0 ? null : extraBases.reduce((total, n) => total + n, 0);
    },
  ],
  ["LOB", "left_on_base"],
  ["TB", "total_bases"],
  ["SB", "stolen_bases"],
];

const PITCHERS: ReadonlyArray<Column> = [
  [
    "IP",
    (s) =>
      typeof s.innings_pitched === "number"
        ? s.innings_pitched.toFixed(1)
        : (s.innings_pitched ?? null),
  ],
  ["H", "hits_allowed"],
  ["R", "runs_allowed"],
  ["ER", "earned_runs"],
  ["K", "strikeouts"],
  ["BB", "walks"],
  ["HR", "home_runs_allowed"],
  ["P-S", (s) => pair(s, "pitches", "strikes", "-")],
  [
    "STR%",
    (s) =>
      typeof s.strikes === "number" && typeof s.pitches === "number" && s.pitches > 0
        ? Math.round((s.strikes / s.pitches) * 100)
        : null,
  ],
];

const TEAM_BATTING = [
  ["Home runs", "home_runs"],
  ["Total bases", "total_bases"],
  ["Walks", "walks"],
  ["Strikeouts", "strikeouts"],
] as const;

function teamRows(game: EngineGame) {
  const a = game.mlbBoxScore?.away;
  const h = game.mlbBoxScore?.home;
  const row = (
    label: string,
    away: unknown,
    home: unknown,
    format: (n: number) => string = String,
  ) => {
    const av = typeof away === "number" ? away : null;
    const hv = typeof home === "number" ? home : null;
    if (av === null && hv === null) return [];
    const total = (av ?? 0) + (hv ?? 0);
    return [
      {
        label,
        away: av === null ? "–" : format(av),
        home: hv === null ? "–" : format(hv),
        share: total > 0 ? (av ?? 0) / total : 0.5,
      },
    ];
  };
  return [
    ...row("Runs", game.away.points, game.home.points),
    ...row("Hits", game.away.hits, game.home.hits),
    ...row("Errors", game.away.errors, game.home.errors),
    ...TEAM_BATTING.flatMap(([label, stat]) =>
      row(label, a?.teamBatting?.[stat], h?.teamBatting?.[stat]),
    ),
    ...row("Left on base", a?.leftOnBase, h?.leftOnBase),
    ...row("Batting avg", a?.teamBatting?.avg, h?.teamBatting?.avg, (n) =>
      n.toFixed(3).replace(/^0/, ""),
    ),
  ];
}

function PlayerTable({
  name,
  players,
  columns,
}: {
  readonly name: string;
  readonly players: ReadonlyArray<EngineMlbBoxPlayer & { readonly decision?: string | null }>;
  readonly columns: ReadonlyArray<Column>;
}) {
  if (players.length === 0) return null;
  return (
    <div role="region" aria-label={name} tabIndex={0} className="overflow-x-auto">
      <table aria-label={name} className="w-full border-collapse whitespace-nowrap">
        <thead>
          <tr className="border-t border-border text-[13px] text-muted-foreground">
            <th scope="col" className="px-4 py-2 text-left font-bold text-foreground">
              {name}
            </th>
            {columns.map(([label]) => (
              <th key={label} scope="col" className="px-2 py-2 text-right font-normal">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.playerId} className="border-t border-border">
              <th scope="row" className="px-4 py-2 text-left text-[15px] font-semibold">
                {p.name}
                {p.decision ? (
                  <span className="font-normal text-muted-foreground"> ({p.decision})</span>
                ) : p.position ? (
                  <span className="font-normal text-muted-foreground"> {p.position}</span>
                ) : null}
              </th>
              {columns.map(([label, stat]) => (
                <td key={label} className="px-2 py-2 text-right font-mono text-[13px] tabular-nums">
                  {(typeof stat === "string" ? p.stats?.[stat] : p.stats && stat(p.stats)) ?? "–"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BoxScore({ game }: { readonly game: EngineGame }) {
  const box = game.mlbBoxScore;
  const [side, setSide] = useState<Side>("away");
  if (!box || !SIDES.some((s) => box[s].batting.length > 0 || box[s].pitching.length > 0))
    return null;
  return (
    <section data-x="box-score" className="border-b border-border">
      <h3 className="px-4 pt-3 pb-2 text-[20px] font-extrabold">Box Score</h3>
      <div role="group" aria-label="Team" className="flex gap-2 px-4 pb-3">
        {SIDES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            className="cursor-pointer rounded-full border border-border px-4 py-1.5 text-[15px] font-bold hover:bg-white/[0.06] aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => setSide(s)}
          >
            {game[s].abbreviation ?? game[s].name}
          </button>
        ))}
      </div>
      <PlayerTable name="Batting" players={box[side].batting} columns={BATTERS} />
      <PlayerTable name="Pitching" players={box[side].pitching} columns={PITCHERS} />
    </section>
  );
}

const DECISIONS = { win: "W", loss: "L", save: "SV" } as const;

function decisionDetail(row: EngineMlbDecision) {
  const record =
    row.kind === "save"
      ? row.saves === null
        ? null
        : `${row.saves} SV`
      : row.wins === null || row.losses === null
        ? null
        : `${row.wins}-${row.losses}`;
  return [record, row.era === null ? null : `${row.era.toFixed(2)} ERA`]
    .filter(Boolean)
    .join(" · ");
}

export function MlbGameStats({ game }: { readonly game: EngineGame }) {
  const decisions = game.status === "COMPLETED" ? game.mlbDecisions : undefined;
  return (
    <div data-x="game-stats">
      {game.lineScore?.length ? <LineScore game={game} /> : null}
      {decisions?.length ? (
        <section className="border-b border-border px-4 py-3">
          <h3 className="pb-2 text-[20px] font-extrabold">Pitching decisions</h3>
          <ul className="space-y-2 text-[15px]">
            {decisions.map((d) => (
              <li key={d.kind} className="flex flex-wrap items-baseline gap-x-3">
                <span className="w-6 font-mono font-semibold">{DECISIONS[d.kind]}</span>
                <span className="font-semibold">{d.name}</span>
                <span className="text-[13px] text-muted-foreground">{decisionDetail(d)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <StatComparison game={game} rows={teamRows(game)} title="Team stats" section="team-stats" />
      <BoxScore game={game} />
      <GameInfo game={game} />
    </div>
  );
}

const BASES = [
  ["second", "top-0 left-4"],
  ["third", "top-4 left-0"],
  ["first", "top-4 left-8"],
] as const;

export function MlbSituation({ game }: { readonly game: EngineGame }) {
  const s = game.mlbSituation;
  if (game.status !== "IN_PROGRESS" || s === undefined || s.halfOver) return null;
  const count = [
    s.outs === null ? null : `${s.outs} ${s.outs === 1 ? "out" : "outs"}`,
    s.balls === null || s.strikes === null ? null : `${s.balls}-${s.strikes}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      aria-label="Game situation"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-4 py-3 text-[13px]"
    >
      <div
        role="img"
        aria-label={s.bases.length > 0 ? `Runners on ${s.bases.join(", ")}` : "Bases empty"}
        className="relative h-7 w-11 shrink-0"
      >
        {BASES.map(([base, position]) => (
          <span
            key={base}
            aria-hidden="true"
            className={`absolute size-3 rotate-45 border border-muted-foreground ${position} ${s.bases.includes(base) ? "bg-foreground" : ""}`}
          />
        ))}
      </div>
      {count ? <span className="font-mono">{count}</span> : null}
      {s.batter === null ? null : (
        <div>
          <p className="text-muted-foreground">Now batting</p>
          <p>{s.batter}</p>
        </div>
      )}
      {s.pitcher === null ? null : (
        <div>
          <p className="text-muted-foreground">Now pitching</p>
          <p>
            {s.pitcher}
            {s.pitchCount === null ? "" : ` · P: ${s.pitchCount}`}
          </p>
        </div>
      )}
    </section>
  );
}
