import type {
  EngineFootballGroup,
  EngineFootballPlayer,
  EngineFootballSide,
  EngineGame,
  EngineStatLine,
} from "@xtend/contracts";
import { useState } from "react";

import { GameInfo, LineScore, StatComparison } from "./GameDetail";

/**
 * X's football Stats tab (NFL and NCAAFB share it), in X's order: line score, Game leaders, Box
 * Score, Team stats. Rows, columns and their rules are X's own, from its football game code.
 */

const SIDES = ["away", "home"] as const;
type Side = (typeof SIDES)[number];
type Stats = EngineFootballSide["stats"];

/** A stat as X counts it: missing or not a number is 0, and counts drop their fraction. */
const count = (line: EngineStatLine | null | undefined, key: string) => {
  const v = line?.[key];
  return typeof v === "number" ? Math.trunc(v) : 0;
};
const decimal = (line: EngineStatLine | null | undefined, key: string) => {
  const v = line?.[key];
  return typeof v === "number" ? v : 0;
};
const ONE_PLACE = new Intl.NumberFormat("en", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
/** Sacks come in halves: X shows "1.5", and a whole number as "2". */
const oneOrWhole = (n: number) => (Number.isInteger(n) ? String(n) : ONE_PLACE.format(n));

const tenths = (line: EngineStatLine | undefined, key: string) =>
  ONE_PLACE.format(decimal(line, key));

const passingYards = (s: NonNullable<Stats>) =>
  s.passing === undefined
    ? 0
    : count(s.passing, s.passing.net_yards === undefined ? "yards" : "net_yards");
const totalYards = (s: NonNullable<Stats>) =>
  s.summary?.total_yards === undefined
    ? passingYards(s) + count(s.rushing, "yards")
    : count(s.summary, "total_yards");
const turnovers = (s: NonNullable<Stats>) =>
  s.summary?.turnovers === undefined
    ? count(s.passing, "interceptions") + count(s.fumbles, "lost_fumbles")
    : count(s.summary, "turnovers");

type Shown = { readonly text: string; readonly value: number };
const plain = (n: number): Shown => ({ text: String(n), value: n });

/** X's Team stats, shown once either side has a stat group X reads. */
function teamRows(game: EngineGame) {
  const [a, h] = [game.football?.away.stats, game.football?.home.stats];
  const sent = (s: Stats | undefined) =>
    s != null &&
    (["passing", "rushing", "first_downs", "thirddown", "fumbles", "penalties"] as const).some(
      (group) => s[group] !== undefined,
    );
  if (a == null || h == null || (!sent(a) && !sent(h))) return [];
  const row = (label: string, read: (s: NonNullable<Stats>) => Shown) => {
    const [av, hv] = [read(a), read(h)];
    const total = Math.max(0, av.value) + Math.max(0, hv.value);
    return {
      label,
      away: av.text,
      home: hv.text,
      share: total > 0 ? Math.max(0, av.value) / total : 0.5,
    };
  };
  return [
    row("Total yards", (s) => plain(totalYards(s))),
    row("Passing yards", (s) => plain(passingYards(s))),
    row("Rushing yards", (s) => plain(count(s.rushing, "yards"))),
    row("First downs", (s) => plain(count(s.first_downs, "total"))),
    row("3rd down", (s) => {
      const [made, tried] = [count(s.thirddown, "successes"), count(s.thirddown, "attempts")];
      return { text: `${made}/${tried}`, value: tried > 0 ? made / tried : 0 };
    }),
    row("Turnovers", (s) => plain(turnovers(s))),
    row("Penalties", (s) => ({
      text: `${count(s.penalties, "penalties")}–${count(s.penalties, "yards")}`,
      value: count(s.penalties, "yards"),
    })),
    row("Time of poss.", (s) => {
      const seconds = count(s.summary, "time_of_possession_seconds");
      return {
        text: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
        value: seconds,
      };
    }),
  ];
}

/** One of X's box score groups: who it lists, their cells, and the order X ranks them in. */
type BoxGroup = {
  readonly title: string;
  readonly columns: ReadonlyArray<string>;
  readonly entry: (
    stats: EngineFootballPlayer["stats"],
  ) => { readonly cells: ReadonlyArray<string>; readonly rank: readonly [number, number] } | null;
};

const ofTried = (made: number, tried: number) => (tried > 0 ? `${made}/${tried}` : "–");

const returns = (title: string, group: EngineFootballGroup): BoxGroup => ({
  title,
  columns: ["RET", "YDS", "AVG", "LNG", "TD"],
  entry: (stats) => {
    const s = stats[group];
    return count(s, "returns") <= 0
      ? null
      : {
          cells: [
            String(count(s, "returns")),
            String(count(s, "yards")),
            tenths(s, "avg_yards"),
            String(count(s, "longest")),
            String(count(s, "touchdowns")),
          ],
          rank: [count(s, "yards"), count(s, "returns")],
        };
  },
});

const BOX_GROUPS: ReadonlyArray<BoxGroup> = [
  {
    title: "Passing",
    columns: ["C/ATT", "YDS", "AVG", "TD", "INT", "SACK", "RTG"],
    entry: ({ passing: s }) =>
      count(s, "attempts") <= 0
        ? null
        : {
            cells: [
              `${count(s, "completions")}/${count(s, "attempts")}`,
              String(count(s, "yards")),
              tenths(s, "avg_yards"),
              String(count(s, "touchdowns")),
              String(count(s, "interceptions")),
              `${count(s, "sacks")}-${count(s, "sack_yards")}`,
              tenths(s, "rating"),
            ],
            rank: [count(s, "attempts"), 0],
          },
  },
  {
    title: "Rushing",
    columns: ["CAR", "YDS", "AVG", "TD", "LNG"],
    entry: ({ rushing: s }) =>
      count(s, "attempts") <= 0
        ? null
        : {
            cells: [
              String(count(s, "attempts")),
              String(count(s, "yards")),
              tenths(s, "avg_yards"),
              String(count(s, "touchdowns")),
              String(count(s, "longest")),
            ],
            rank: [count(s, "yards"), count(s, "attempts")],
          },
  },
  {
    title: "Receiving",
    columns: ["REC", "TGT", "YDS", "AVG", "TD", "LNG"],
    entry: ({ receiving: s }) =>
      count(s, "receptions") <= 0
        ? null
        : {
            cells: [
              String(count(s, "receptions")),
              String(count(s, "targets")),
              String(count(s, "yards")),
              tenths(s, "avg_yards"),
              String(count(s, "touchdowns")),
              String(count(s, "longest")),
            ],
            rank: [count(s, "yards"), count(s, "receptions")],
          },
  },
  returns("Kick Returning", "kick_returns"),
  returns("Punt Returning", "punt_returns"),
  returns("Interception Returning", "int_returns"),
  {
    title: "Defense",
    columns: ["TCKL", "SOLO", "SACK", "TFL", "INT", "PD", "FF"],
    entry: ({ defense: s }) => {
      if (s === undefined) return null;
      const combined = count(s, "combined");
      const plays =
        combined +
        count(s, "interceptions") +
        count(s, "passes_defended") +
        count(s, "forced_fumbles");
      return plays <= 0 && decimal(s, "sacks") <= 0 && decimal(s, "tloss") <= 0
        ? null
        : {
            cells: [
              String(combined),
              String(count(s, "tackles")),
              tenths(s, "sacks"),
              tenths(s, "tloss"),
              String(count(s, "interceptions")),
              String(count(s, "passes_defended")),
              String(count(s, "forced_fumbles")),
            ],
            rank: [combined, decimal(s, "sacks")],
          };
    },
  },
  {
    title: "Kicking",
    columns: ["FG", "XP", "LNG"],
    entry: ({ field_goals: fg, extra_points: xp }) => {
      const [fgTried, xpTried] = [count(fg, "attempts"), count(xp, "attempts")];
      if (fgTried <= 0 && xpTried <= 0) return null;
      const longest = count(fg, "longest");
      return {
        cells: [
          ofTried(count(fg, "made"), fgTried),
          ofTried(count(xp, "made"), xpTried),
          longest > 0 ? String(longest) : "–",
        ],
        rank: [fgTried + xpTried, 0],
      };
    },
  },
  {
    title: "Punting",
    columns: ["PUNTS", "YDS", "AVG", "NET", "IN20", "LNG"],
    entry: ({ punts: s }) =>
      count(s, "attempts") <= 0
        ? null
        : {
            cells: [
              String(count(s, "attempts")),
              String(count(s, "yards")),
              tenths(s, "avg_yards"),
              tenths(s, "avg_net_yards"),
              String(count(s, "inside20")),
              String(count(s, "longest")),
            ],
            rank: [count(s, "attempts"), 0],
          },
  },
];

/** A side's box score: each of X's groups that lists anyone, players ranked as X ranks them. */
const boxGroups = (players: ReadonlyArray<EngineFootballPlayer>) =>
  BOX_GROUPS.flatMap((group) => {
    const rows = players
      .flatMap((player) => {
        const entry = group.entry(player.stats);
        return entry === null ? [] : [{ player, ...entry }];
      })
      .toSorted((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1]);
    return rows.length === 0 ? [] : [{ ...group, rows }];
  });

const cell = "px-2 py-2 text-right font-mono text-[13px] tabular-nums whitespace-nowrap";

function BoxScore({ game }: { readonly game: EngineGame }) {
  const [side, setSide] = useState<Side>("away");
  const football = game.football;
  if (football === undefined || SIDES.every((s) => boxGroups(football[s].players).length === 0))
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
      {boxGroups(football[side].players).map((group) => (
        <div
          key={group.title}
          role="region"
          aria-label={group.title}
          tabIndex={0}
          className="overflow-x-auto"
        >
          <table aria-label={group.title} className="w-full border-collapse whitespace-nowrap">
            <thead>
              <tr className="border-t border-border text-[13px] text-muted-foreground">
                <th scope="col" className="px-4 py-2 text-left font-bold text-foreground">
                  {group.title}
                </th>
                {group.columns.map((label) => (
                  <th key={label} scope="col" className="px-2 py-2 text-right font-normal">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.rows.map(({ player, cells }) => (
                <tr key={player.playerId} className="border-t border-border">
                  <th scope="row" className="px-4 py-2 text-left text-[15px] font-semibold">
                    {player.name}
                  </th>
                  {cells.map((value, i) => (
                    <td key={group.columns[i]} className={cell}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

/** "22/31, 2 TD, 1 INT", as X words a leader's line; counts of 0 are left out. */
const detail = (parts: ReadonlyArray<string | null>) => parts.filter(Boolean).join(", ");
const some = (n: number, unit: string) => (n > 0 ? `${n} ${unit}` : null);

type Leader = { readonly value: number; readonly volume: number; readonly detail: string };
const LEADERS: ReadonlyArray<
  readonly [title: string, stat: (stats: EngineFootballPlayer["stats"]) => Leader | null]
> = [
  [
    "Passing",
    ({ passing: s, rushing }) =>
      count(s, "attempts") <= 0
        ? null
        : {
            value: count(s, "yards"),
            volume: count(s, "attempts"),
            detail: detail([
              `${count(s, "completions")}/${count(s, "attempts")}`,
              some(count(s, "touchdowns"), "TD"),
              some(count(s, "interceptions"), "INT"),
              some(count(rushing, "touchdowns"), "RUSH TD"),
            ]),
          },
  ],
  [
    "Rushing",
    ({ rushing: s, receiving }) =>
      count(s, "attempts") <= 0
        ? null
        : {
            value: count(s, "yards"),
            volume: count(s, "attempts"),
            detail: detail([
              `${count(s, "attempts")} CAR`,
              some(count(s, "touchdowns"), "TD"),
              some(count(receiving, "touchdowns"), "REC TD"),
            ]),
          },
  ],
  [
    "Receiving",
    ({ receiving: s, rushing }) =>
      count(s, "receptions") <= 0
        ? null
        : {
            value: count(s, "yards"),
            volume: count(s, "receptions"),
            detail: detail([
              `${count(s, "receptions")} REC`,
              some(count(s, "touchdowns"), "TD"),
              some(count(rushing, "touchdowns"), "RUSH TD"),
            ]),
          },
  ],
  [
    "Tackles",
    ({ defense: s }) =>
      count(s, "combined") <= 0
        ? null
        : {
            value: count(s, "combined"),
            volume: count(s, "tackles"),
            detail: some(count(s, "tackles"), "SOLO") ?? "",
          },
  ],
  [
    "Sacks",
    ({ defense: s }) =>
      decimal(s, "sacks") <= 0
        ? null
        : { value: decimal(s, "sacks"), volume: count(s, "combined"), detail: "" },
  ],
];

/** Per category, each side's leader: the most, then the most tries, as X ranks them. */
function leaderRows(game: EngineGame) {
  const football = game.football;
  if (football === undefined) return [];
  return LEADERS.flatMap(([title, stat]) => {
    const best = (at: Side) =>
      football[at].players
        .flatMap((player) => {
          const line = stat(player.stats);
          return line === null ? [] : [{ player, ...line }];
        })
        .toSorted(
          (a, b) =>
            b.value - a.value || b.volume - a.volume || b.player.name.localeCompare(a.player.name),
        )[0] ?? null;
    const [away, home] = [best("away"), best("home")];
    return away === null && home === null ? [] : [{ title, away, home }];
  });
}

function Leaders({ game }: { readonly game: EngineGame }) {
  const rows = leaderRows(game);
  if (rows.length === 0) return null;
  const who = (l: ReturnType<typeof leaderRows>[number][Side], end?: boolean) => (
    <span className={`min-w-0 ${end === true ? "text-right" : ""}`}>
      <span className="block truncate">{l?.player.name ?? "–"}</span>
      <span className="block font-bold">{l === null ? "" : oneOrWhole(l.value)}</span>
      {l?.detail ? (
        <span className="block truncate text-[13px] text-muted-foreground">{l.detail}</span>
      ) : null}
    </span>
  );
  return (
    <section data-x="game-leaders" className="border-b border-border pb-2">
      <h3 className="px-4 pt-3 pb-2 text-[20px] font-extrabold">Game leaders</h3>
      <ul>
        {rows.map((r) => (
          <li
            key={r.title}
            aria-label={r.title}
            className="grid grid-cols-[1fr_auto_1fr] items-start gap-4 px-4 py-2 text-[15px]"
          >
            {who(r.away)}
            <span className="pt-0.5 text-[13px] text-muted-foreground">{r.title}</span>
            {who(r.home, true)}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FootballGameStats({ game }: { readonly game: EngineGame }) {
  return (
    <div data-x="game-stats">
      {game.lineScore?.length ? <LineScore game={game} /> : null}
      <Leaders game={game} />
      <BoxScore game={game} />
      <StatComparison game={game} rows={teamRows(game)} title="Team stats" section="team-stats" />
      <GameInfo game={game} />
    </div>
  );
}

const ORDINAL = ["", "1st", "2nd", "3rd", "4th"];

/** X's down and distance while a game is on: "BRK ball · 2nd & 7 at HRN 34". */
export function FootballSituation({ game }: { readonly game: EngineGame }) {
  const s = game.footballSituation;
  if (game.status !== "IN_PROGRESS" || game.halftime === true || s == null) return null;
  const spot =
    s.yardline === null
      ? null
      : s.yardlineTeam === null
        ? String(s.yardline)
        : `${s.yardlineTeam} ${s.yardline}`;
  const down =
    s.down === null || ORDINAL[s.down] === undefined
      ? null
      : `${ORDINAL[s.down]}${s.yardsToFirst === null ? "" : ` & ${s.yardsToFirst}`}${spot === null ? "" : ` at ${spot}`}`;
  const ball =
    s.possession === null
      ? null
      : `${game[s.possession].abbreviation ?? game[s.possession].name} ball`;
  const text = [ball, down ?? (spot === null ? null : `Ball on ${spot}`)]
    .filter(Boolean)
    .join(" · ");
  if (text === "") return null;
  return (
    <section
      aria-label="Game situation"
      className="border-b border-border px-4 py-3 text-[13px] font-semibold"
    >
      {text}
    </section>
  );
}
