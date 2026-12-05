import type {
  EngineBoxPlayer,
  EngineBoxSide,
  EngineGame,
  EngineGamePeriod,
  EngineNbaMatchupSide,
  EngineNbaSeasonStats,
  EngineOddsMarket,
  EngineStatLine,
} from "@xtend/contracts";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { phase, sidesOf } from "./Sports";

/**
 * X's game page beyond its posts, drawn from what X's game calls sent: the Stats tab (line score,
 * Team stats, Box Score, Game leaders, then when, where and on which network) and the Odds tab.
 * Labels and columns are X's own, from its NBA game bundle.
 */

type Side = "away" | "home";
const SIDES = ["away", "home"] as const;

const num = (line: EngineStatLine | null, key: string) => {
  const v = line?.[key];
  return typeof v === "number" ? v : null;
};

/** X's period labels include "OT", "2OT" and "SO". */
const periodLabel = (p: EngineGamePeriod, regulation: number) => {
  if (p.periodType === "SHOOTOUT") return "SO";
  const overtime =
    p.periodType === "OVERTIME" ||
    (p.periodType !== "QUARTER" && p.periodType !== "PERIOD" && p.period > regulation)
      ? Math.max(1, p.period - regulation)
      : null;
  return overtime === null ? String(p.period) : overtime > 1 ? `${overtime}OT` : "OT";
};

const lineScoreColumns = (game: EngineGame) => {
  const played = (game.lineScore ?? []).toSorted((a, b) => a.period - b.period);
  const regulation = game.league === "mlb" ? 9 : game.league === "nhl" ? 3 : 4;
  const periods = [...played];
  for (let n = 1; n <= regulation; n++)
    if (!played.some((p) => p.period === n))
      periods.push({ period: n, periodType: null, away: null, home: null });
  // X's football overtimes read "OT", or "OT1", "OT2" once there is more than one.
  const overtimes = played.filter((p) => p.periodType === "OVERTIME").length;
  const football = game.league === "nfl" || game.league === "ncaafb";
  const label = (p: EngineGamePeriod) =>
    game.league === "mlb"
      ? String(p.period)
      : football && p.periodType === "OVERTIME"
        ? overtimes === 1
          ? "OT"
          : `OT${p.period - regulation}`
        : periodLabel(p, regulation);
  const columns = periods
    .sort((a, b) => a.period - b.period)
    .map((p) => ({
      label: label(p),
      away: p.away,
      home: p.home,
    }));
  const total = (at: Side) => game[at].points ?? played.reduce((sum, p) => sum + (p[at] ?? 0), 0);
  return { columns, total: { away: total("away"), home: total("home") } };
};

/** "45.5% (40/88)", as X's Team stats words a made-of-attempted line. */
const shooting = (made: number, attempted: number) =>
  `${((made / attempted) * 100).toFixed(1)}% (${made}/${attempted})`;

/** X's Team stats rows, each side's text and the away side's share of the bar. */
const teamStatRows = (box: NonNullable<EngineGame["boxScore"]>) => {
  const [a, h] = [box.away.team, box.home.team];
  const ratio = (label: string, made: string, att: string) => {
    const [am, aa, hm, ha] = [num(a, made), num(a, att), num(h, made), num(h, att)];
    return am === null || aa === null || hm === null || ha === null || aa <= 0 || ha <= 0
      ? null
      : {
          label,
          away: shooting(am, aa),
          home: shooting(hm, ha),
          share: share(am / aa, hm / ha),
        };
  };
  const count = (label: string, key: string) => {
    const [av, hv] = [num(a, key), num(h, key)];
    return av === null || hv === null
      ? null
      : { label, away: String(av), home: String(hv), share: share(av, hv) };
  };
  return [
    ratio("Field Goals", "field_goals_made", "field_goals_att"),
    ratio("3-Pointers", "three_points_made", "three_points_att"),
    ratio("Free Throws", "free_throws_made", "free_throws_att"),
    count("Rebounds", "rebounds"),
    count("Assists", "assists"),
    count("Steals", "steals"),
    count("Blocks", "blocks"),
    count("Turnovers", "turnovers"),
    count("Points in the Paint", "points_in_paint"),
    count("Fast Break Points", "fast_break_points"),
  ].flatMap((row) => row ?? []);
};
const share = (away: number, home: number) => (away + home === 0 ? 0.5 : away / (away + home));

const SEASON_AVERAGE = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const SEASON_PERCENT = new Intl.NumberFormat("en", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const perGame = (line: EngineStatLine | null, key: string) => {
  const games = num(line, "games_played");
  const total = num(line, key);
  return total === null || games === null || games <= 0 ? null : total / games;
};

function seasonRows(away: EngineNbaSeasonStats | null, home: EngineNbaSeasonStats | null) {
  if (away === null || home === null) return [];
  const row = (label: string, a: number | null, h: number | null, format: (n: number) => string) =>
    a === null || h === null
      ? []
      : [{ label, away: format(a), home: format(h), share: share(a, h) }];
  const ratio = (line: EngineStatLine | null, made: string, attempts: string) => {
    const m = num(line, made);
    const a = num(line, attempts);
    return m === null || a === null || a <= 0 ? null : m / a;
  };
  const shootingRows = [
    ["Field Goals", "field_goals_made", "field_goals_att"],
    ["3-Pointers", "three_points_made", "three_points_att"],
    ["Free Throws", "free_throws_made", "free_throws_att"],
  ] as const;
  const countingRows = [
    ["Rebounds", "rebounds"],
    ["Assists", "assists"],
    ["Steals", "steals"],
    ["Blocks", "blocks"],
    ["Turnovers", "turnovers"],
  ] as const;
  return [
    ...shootingRows.flatMap(([label, made, attempts]) =>
      row(
        label,
        ratio(away.team, made, attempts),
        ratio(home.team, made, attempts),
        SEASON_PERCENT.format,
      ),
    ),
    ...row(
      "Points per game",
      perGame(away.team, "points"),
      perGame(home.team, "points"),
      SEASON_AVERAGE.format,
    ),
    ...row(
      "Points allowed per game",
      perGame(away.opponent, "points"),
      perGame(home.opponent, "points"),
      SEASON_AVERAGE.format,
    ),
    ...countingRows.flatMap(([label, key]) =>
      row(label, perGame(away.team, key), perGame(home.team, key), SEASON_AVERAGE.format),
    ),
  ];
}

/** X's Game leaders: per stat, each side's player with the most of it, the first on a tie. */
const gameLeaders = (box: NonNullable<EngineGame["boxScore"]>, league?: EngineGame["league"]) => {
  const categories =
    league === "nhl"
      ? ([
          ["Goals", "goals", "G"],
          ["Assists", "assists", "A"],
          ["Points", "points", "P"],
        ] as const)
      : ([
          ["Points", "points", "PTS"],
          ["Rebounds", "rebounds", "REB"],
          ["Assists", "assists", "AST"],
        ] as const);
  return categories.flatMap(([title, key, unit]) => {
    const best = (side: EngineBoxSide) =>
      side.players.reduce<{ player: EngineBoxPlayer; value: number } | null>((top, player) => {
        const value = num(player.stats, key);
        return (league !== "nhl" || player.played) && value !== null && value > (top?.value ?? 0)
          ? { player, value }
          : top;
      }, null);
    const [away, home] = [best(box.away), best(box.home)];
    return away === null && home === null ? [] : [{ title, unit, away, home }];
  });
};

/** A count from a stat line, or X's dash. */
const stat = (key: string) => (s: EngineStatLine | null) => String(num(s, key) ?? "–");
/** Made-attempted, as X's box score writes a shooting line: "8-15". */
const made = (m: string, a: string) => (s: EngineStatLine | null) => {
  const [mv, av] = [num(s, m), num(s, a)];
  return mv === null || av === null ? "–" : `${mv}-${av}`;
};

/** X's Box Score columns, each read from a player's line or the team's totals. */
const BOX_COLUMNS: ReadonlyArray<readonly [string, (s: EngineStatLine | null) => string]> = [
  ["MIN", (s) => (typeof s?.minutes === "string" && s.minutes !== "" ? s.minutes : "–")],
  ["PTS", stat("points")],
  ["FG", made("field_goals_made", "field_goals_att")],
  ["3PT", made("three_points_made", "three_points_att")],
  ["FT", made("free_throws_made", "free_throws_att")],
  ["REB", stat("rebounds")],
  ["AST", stat("assists")],
  ["TO", stat("turnovers")],
  ["STL", stat("steals")],
  ["BLK", stat("blocks")],
  ["OREB", stat("offensive_rebounds")],
  ["DREB", stat("defensive_rebounds")],
  ["PF", stat("personal_fouls")],
  [
    "+/-",
    (s) => {
      const v = num(s, "plus_minus");
      return v === null ? "–" : v > 0 ? `+${v}` : String(v);
    },
  ],
];

const DAY = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });

const heading = "px-4 pt-3 pb-2 text-[20px] font-extrabold";
const cell = "px-2 py-2 text-right font-mono text-[13px] tabular-nums whitespace-nowrap";
const abbr = (game: EngineGame, at: Side) => game[at].abbreviation ?? game[at].name ?? "";

export function LineScore({ game }: { readonly game: EngineGame }) {
  const { columns, total } = lineScoreColumns(game);
  const shots = game.away.shots !== undefined || game.home.shots !== undefined;
  const baseball = game.league === "mlb";
  return (
    <section
      data-x="line-score"
      aria-label={baseball ? "Inning scores" : undefined}
      tabIndex={baseball ? 0 : undefined}
      className="overflow-x-auto border-b border-border"
    >
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-[13px] text-[#71767b]">
            <th className="px-4 py-2 text-left font-normal">Team</th>
            {columns.map((c) => (
              <th key={c.label} className={cn(cell, "font-normal")}>
                {c.label}
              </th>
            ))}
            <th className={cn(cell, "pr-4 font-normal")}>{baseball ? "R" : "T"}</th>
            {baseball ? (
              <>
                <th className={cn(cell, "font-normal")}>H</th>
                <th className={cn(cell, "pr-4 font-normal")}>E</th>
              </>
            ) : null}
            {shots ? <th className={cn(cell, "pr-4 font-normal")}>SOG</th> : null}
          </tr>
        </thead>
        <tbody>
          {SIDES.map((at) => (
            <tr key={at} className="border-t border-border">
              <td className="px-4 py-2 text-[15px] font-bold whitespace-nowrap">
                {game[at].name ?? abbr(game, at)}
              </td>
              {columns.map((c) => (
                <td key={c.label} className={cell}>
                  {c[at] ?? "-"}
                </td>
              ))}
              <td className={cn(cell, "pr-4 font-bold")}>{total[at]}</td>
              {baseball ? (
                <>
                  <td className={cell}>{game[at].hits ?? "-"}</td>
                  <td className={cn(cell, "pr-4")}>{game[at].errors ?? "-"}</td>
                </>
              ) : null}
              {shots ? <td className={cn(cell, "pr-4")}>{game[at].shots ?? "-"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function StatComparison({
  game,
  rows,
  title,
  section,
}: {
  readonly game: EngineGame;
  readonly rows: ReturnType<typeof teamStatRows>;
  readonly title: string;
  readonly section: string;
}) {
  if (rows.length === 0) return null;
  const [first, second] = sidesOf(game);
  return (
    <section data-x={section} className="border-b border-border pb-3">
      <h3 className={heading}>{title}</h3>
      <div className="flex justify-between px-4 pb-1 text-[13px] font-bold">
        <span>{abbr(game, first)}</span>
        <span>{abbr(game, second)}</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.label} className="px-4 py-2 text-[15px]">
            <div className="grid grid-cols-[1fr_2fr_1fr] items-center gap-2">
              <span className="font-mono tabular-nums">{r[first]}</span>
              <span className="text-center text-[13px] text-[#71767b]">{r.label}</span>
              <span className="text-right font-mono tabular-nums">{r[second]}</span>
            </div>
            <div className="mt-1.5 flex h-1 gap-1 overflow-hidden rounded-full">
              {/* `share` is the away side's; the first side's bar leads. */}
              {[first, second].map((at, i) => (
                <span
                  key={at}
                  className={cn("rounded-full", i === 0 ? "bg-foreground" : "bg-[#536471]")}
                  style={{ flexGrow: at === "away" ? r.share : 1 - r.share }}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const INJURY_STATUS = new Map([
  ["day_to_day", ["DTD", "Day-to-day"]],
  ["injured_reserve", ["IR", "Injured reserve"]],
  ["out", ["O", "Out"]],
]);

function InjuryReport({
  game,
  matchup,
}: {
  readonly game: EngineGame;
  readonly matchup: Readonly<Record<Side, EngineNbaMatchupSide>>;
}) {
  const [side, setSide] = useState<Side>("away");
  if (matchup.away.injuries.length === 0 && matchup.home.injuries.length === 0) return null;
  const injuries = matchup[side].injuries;
  return (
    <section data-x="injury-report" className="border-b border-border pb-3">
      <h3 className={heading}>Injury report</h3>
      <div role="group" aria-label="Injury report team" className="flex gap-2 px-4 pb-3">
        {SIDES.map((team) => (
          <button
            key={team}
            type="button"
            aria-pressed={side === team}
            className="cursor-pointer rounded-full border border-border px-4 py-1.5 text-[15px] font-bold hover:bg-white/[0.06] aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => setSide(team)}
          >
            {game[team].name ?? abbr(game, team)}
          </button>
        ))}
      </div>
      {injuries.length === 0 ? (
        <p className="px-4 py-2 text-[13px] text-[#71767b]">No injuries reported</p>
      ) : (
        <table className="w-full table-fixed text-left">
          <thead className="text-[11px] uppercase text-[#71767b]">
            <tr>
              <th scope="col" className="w-3/5 px-4 py-1 font-normal">
                Name
              </th>
              <th scope="col" className="pr-4 py-1 font-normal">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {injuries.map((player) => {
              const [code, status] = INJURY_STATUS.get(player.status?.toLowerCase() ?? "") ?? [
                "U",
                "Unknown",
              ];
              return (
                <tr key={player.playerId} className="border-t border-border text-[13px]">
                  <td className="px-4 py-2">
                    <div className="wrap-break-word font-semibold">{player.name}</div>
                    {player.position === null ? null : (
                      <div className="text-[#71767b]">{player.position}</div>
                    )}
                  </td>
                  <td className="wrap-break-word py-2 pr-4 text-[#71767b]">
                    <span aria-hidden="true" className="font-bold text-foreground">
                      {code}
                    </span>
                    <span className="sr-only">{status}</span> {player.injury ?? "Undisclosed"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

const RECENT_DAY = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

function RecentGames({
  game,
  matchup,
}: {
  readonly game: EngineGame;
  readonly matchup: Readonly<Record<Side, EngineNbaMatchupSide>>;
}) {
  const count = Math.min(matchup.away.recent.length, matchup.home.recent.length);
  if (count === 0) return null;
  return (
    <section
      aria-label="Recent games"
      data-x="recent-games"
      className="grid grid-cols-2 divide-x divide-border border-b border-border"
    >
      {SIDES.map((side) => (
        <table key={side} className="w-full text-left text-[13px]">
          <caption className="px-3 pt-3 pb-2 text-left text-[15px] font-bold">
            {game[side].name ?? abbr(game, side)}
          </caption>
          <thead className="text-[11px] uppercase text-[#71767b]">
            <tr>
              <th scope="col" className="py-1 pl-3 font-normal">
                Date
              </th>
              <th scope="col" className="px-1 py-1 font-normal">
                Opp
              </th>
              <th scope="col" className="py-1 pr-3 text-right font-normal">
                Result
              </th>
            </tr>
          </thead>
          <tbody>
            {matchup[side].recent.slice(0, count).map((row) => {
              const result =
                row.points === row.opponentPoints
                  ? "T"
                  : row.points > row.opponentPoints
                    ? "W"
                    : "L";
              return (
                <tr key={row.gameId} className="border-t border-border">
                  <td className="py-2 pl-3 text-[#71767b]">
                    {RECENT_DAY.format(new Date(row.startsAt))}
                  </td>
                  <td className="px-1 py-2 wrap-anywhere">{row.opponent}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "font-bold",
                        result === "W" && "text-[#00ba7c]",
                        result === "L" && "text-[#f4212e]",
                      )}
                    >
                      {result}
                    </span>
                    <span className="sr-only">
                      {result === "W" ? "Win" : result === "L" ? "Loss" : "Tie"}
                    </span>{" "}
                    {row.points}-{row.opponentPoints}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
    </section>
  );
}

export function GamePregame({
  game,
  matchup,
}: {
  readonly game: EngineGame;
  readonly matchup: Readonly<Record<Side, EngineNbaMatchupSide>> | null;
}) {
  const rows =
    matchup === null ? [] : seasonRows(matchup.away.seasonStats, matchup.home.seasonStats);
  const showMatchup =
    matchup !== null &&
    (rows.length > 0 ||
      matchup.away.injuries.length > 0 ||
      matchup.home.injuries.length > 0 ||
      (matchup.away.recent.length > 0 && matchup.home.recent.length > 0));
  return (
    <div data-x="game-pregame">
      <GameInfo game={game} />
      {showMatchup ? (
        <>
          <StatComparison game={game} rows={rows} title="Season stats" section="season-stats" />
          <InjuryReport game={game} matchup={matchup} />
          <RecentGames game={game} matchup={matchup} />
        </>
      ) : (
        <NoStats />
      )}
    </div>
  );
}

function BoxScore({
  game,
  box,
}: {
  readonly game: EngineGame;
  readonly box: EngineGame["boxScore"];
}) {
  const [at, setAt] = useState<Side>("away");
  if (box === null || (box.away.players.length === 0 && box.home.players.length === 0)) return null;
  const side = box[at];
  const groups = [
    { title: "Starters", players: side.players.filter((p) => p.starter) },
    { title: "Bench", players: side.players.filter((p) => !p.starter) },
  ].filter((g) => g.players.length > 0);
  const last = groups.length - 1;
  // X's Team row closes the last group: the team's score, its totals, no minutes or +/-.
  const teamLine: EngineStatLine = {
    ...side.team,
    points: game[at].points ?? num(side.team, "points") ?? 0,
  };
  return (
    <section data-x="box-score" className="border-b border-border">
      <h3 className={heading}>Box Score</h3>
      <div role="radiogroup" aria-label="Team" className="flex gap-2 px-4 pb-3">
        {SIDES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === at}
            className="cursor-pointer rounded-full border border-border px-4 py-1.5 text-[15px] font-bold transition-colors duration-150 hover:bg-white/[0.06] aria-checked:border-foreground aria-checked:bg-foreground aria-checked:text-background"
            onClick={() => setAt(s)}
          >
            {abbr(game, s)}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          {groups.map((g, i) => (
            <tbody key={g.title}>
              <tr className="border-t border-border text-[13px] text-[#71767b]">
                <th scope="colgroup" className="px-4 py-2 text-left font-bold text-foreground">
                  {g.title}
                </th>
                {BOX_COLUMNS.map(([label]) => (
                  <th key={label} className={cn(cell, "font-normal")}>
                    {label}
                  </th>
                ))}
              </tr>
              {g.players.map((p) => (
                <tr key={p.playerId} className="border-t border-border">
                  <th
                    scope="row"
                    className="px-4 py-2 text-left text-[15px] font-normal whitespace-nowrap"
                  >
                    {/* X's "name, position". */}
                    <span className="font-bold">{p.name}</span>
                    {p.position === null ? null : (
                      <span className="text-[#71767b]">, {p.position}</span>
                    )}
                  </th>
                  {BOX_COLUMNS.map(([label, value]) => (
                    <td key={label} className={cell}>
                      {p.played ? value(p.stats) : "–"}
                    </td>
                  ))}
                </tr>
              ))}
              {i === last ? (
                <tr className="border-t border-border">
                  <th scope="row" className="px-4 py-2 text-left text-[15px] font-bold">
                    Team
                  </th>
                  {BOX_COLUMNS.map(([label, value]) => (
                    <td key={label} className={cn(cell, "font-bold")}>
                      {label === "MIN" || label === "+/-" ? "–" : value(teamLine)}
                    </td>
                  ))}
                </tr>
              ) : null}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

export function Leaders({ game }: { readonly game: EngineGame }) {
  const rows = game.boxScore === null ? [] : gameLeaders(game.boxScore, game.league);
  if (rows.length === 0) return null;
  const who = (l: ReturnType<typeof gameLeaders>[number][Side], unit: string, end?: boolean) => (
    <span className={cn("min-w-0", end === true && "text-right")}>
      <span className="block truncate">{l?.player.name ?? "–"}</span>
      <span className="block font-bold">{l === null ? "" : `${l.value} ${unit}`}</span>
    </span>
  );
  return (
    <section data-x="game-leaders" className="border-b border-border pb-2">
      <h3 className={heading}>Game leaders</h3>
      <ul>
        {rows.map((r) => (
          <li
            key={r.title}
            aria-label={r.title}
            className="grid grid-cols-2 gap-6 px-4 py-2 text-center text-[15px]"
          >
            {who(r.away, r.unit)}
            {who(r.home, r.unit)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** X's lines under a game's stats: When, Where, Watch, and Watch live while it is on. */
export function GameInfo({ game }: { readonly game: EngineGame }) {
  const start = game.startsAt === null ? null : new Date(game.startsAt);
  const venue = [game.venue?.name, game.venue?.city].filter((v) => v != null).join(" · ");
  const rows = [
    ["When", start === null ? "" : `${DAY.format(start)} · ${TIME.format(start)}`],
    ["Where", venue],
    ["Watch", (game.broadcasts ?? []).join(", ")],
  ].filter(([, v]) => v !== "");
  const watch = phase(game) === "live" ? game.watchUrl : null;
  if (rows.length === 0 && watch === null) return null;
  return (
    <section data-x="game-info" className="flex flex-col gap-4 px-4 py-4">
      {rows.map(([label, value]) => (
        <div key={label}>
          <p className="text-[13px] text-[#71767b]">{label}</p>
          <p className="text-[15px]">{value}</p>
        </div>
      ))}
      {watch === null ? null : (
        <a
          href={watch}
          target="_blank"
          rel="noreferrer"
          className="self-start rounded-full border border-border px-4 py-1.5 text-[15px] font-bold text-[#1d9bf0] transition-colors duration-150 hover:bg-white/[0.06]"
        >
          Watch live
        </a>
      )}
    </section>
  );
}

function NoStats() {
  return (
    <p className="border-b border-border px-4 py-8 text-center text-[15px] text-[#71767b]">
      Stats available at tip-off
    </p>
  );
}

/** X's live and final Stats tab. */
export function GameStats({ game }: { readonly game: EngineGame }) {
  const box = game.boxScore;
  const started = game.lineScore !== null && game.lineScore.length > 0;
  return (
    <div data-x="game-stats">
      {started ? <LineScore game={game} /> : null}
      <StatComparison
        game={game}
        rows={box === null ? [] : teamStatRows(box)}
        title="Team stats"
        section="team-stats"
      />
      <BoxScore game={game} box={box} />
      <Leaders game={game} />
      {!started && box === null ? <NoStats /> : null}
      <GameInfo game={game} />
    </div>
  );
}

const MARKETS = [
  ["Spread", "spread"],
  ["Total", "total"],
  ["To win", "moneyLine"],
] as const;

function Market({ market }: { readonly market: EngineOddsMarket | null }) {
  return (
    <td className="px-1 py-1.5">
      <span className="flex h-[42px] flex-col items-center justify-center rounded-md bg-white/[0.06] px-1 font-mono text-[13px] tabular-nums">
        {market === null ? (
          <span className="text-[#71767b]">–</span>
        ) : (
          <>
            <span className="opacity-85">{market.title ?? ""}</span>
            {market.subTitle === null ? null : <span>{market.subTitle}</span>}
          </>
        )}
      </span>
    </td>
  );
}

/** X's Odds tab: its sportsbook's spread, total and moneyline per side (and soccer's draw). */
export function GameOdds({ game }: { readonly game: EngineGame }) {
  const odds = game.odds;
  if (odds === null) return null;
  const by = <span className="text-[13px] font-bold">Odds by BetMGM</span>;
  return (
    <section data-x="game-odds" className="border-b border-border px-4 py-3">
      {odds.url === null ? (
        by
      ) : (
        <a href={odds.url} target="_blank" rel="noreferrer" className="hover:underline">
          {by}
        </a>
      )}
      <table className="mt-2 w-full border-collapse">
        <thead>
          <tr className="text-[13px] text-[#71767b]">
            <th className="py-1 text-left font-normal">
              <span className="sr-only">Team</span>
            </th>
            {MARKETS.map(([label]) => (
              <th key={label} className="w-[72px] px-1 py-1 text-center font-normal">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[
            ...sidesOf(game).map((at) => ({
              row: at,
              label: game[at].name ?? abbr(game, at),
              side: odds[at],
            })),
            ...(odds.draw == null ? [] : [{ row: "draw", label: "Draw", side: odds.draw }]),
          ].map(({ row, label, side }) => (
            <tr key={row}>
              <th scope="row" className="py-1.5 text-left text-[15px] font-bold">
                {label}
              </th>
              {MARKETS.map(([market, key]) => (
                <Market key={market} market={side?.[key] ?? null} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[13px] text-[#71767b]">Gambling problem? Call 1-800-GAMBLER</p>
    </section>
  );
}
