import type { EngineGame, EngineSoccerPlayer, EngineStatLine } from "@xtend/contracts";
import { useState } from "react";

import { GameInfo, StatComparison } from "./GameDetail";
import { sidesOf } from "./Sports";

/**
 * X's soccer Stats tab, from its SoccerGame bundle: team stats in X's three groups, each side's
 * players by position, game leaders and managers. Home is drawn first, as X draws it.
 */

type Side = "away" | "home";
type Stats = EngineStatLine | null | undefined;

const sum = (stats: Stats, keys: ReadonlyArray<string>) => {
  const values = keys.flatMap((key) => {
    const v = stats?.[key];
    return typeof v === "number" ? [v] : [];
  });
  return values.length === 0 ? null : values.reduce((total, v) => total + v, 0);
};

const RED_CARDS = ["red_cards", "yellow_red_cards"];

const TEAM_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly section: string;
  readonly rows: ReadonlyArray<readonly [label: string, keys: ReadonlyArray<string>]>;
}> = [
  {
    title: "Team stats",
    section: "team-stats",
    rows: [
      ["Possession", ["ball_possession"]],
      ["Shots", ["shots_total"]],
      ["Shots on target", ["shots_on_target"]],
      ["Shots off target", ["shots_off_target"]],
      ["Blocked shots", ["shots_blocked"]],
      ["Saves", ["shots_saved"]],
    ],
  },
  {
    title: "Set pieces",
    section: "set-pieces",
    rows: [
      ["Corners", ["corner_kicks"]],
      ["Free kicks", ["free_kicks"]],
      ["Goal kicks", ["goal_kicks"]],
      ["Throw-ins", ["throw_ins"]],
      ["Offsides", ["offsides"]],
    ],
  },
  {
    title: "Discipline",
    section: "discipline",
    rows: [
      ["Fouls", ["fouls"]],
      ["Yellow Cards", ["yellow_cards"]],
      ["Red Cards", RED_CARDS],
    ],
  },
];

/** X shows a team row only when both sides have it. */
function teamRows(game: EngineGame, rows: (typeof TEAM_GROUPS)[number]["rows"]) {
  return rows.flatMap(([label, keys]) => {
    const away = sum(game.soccer?.away.stats, keys);
    const home = sum(game.soccer?.home.stats, keys);
    if (away === null || home === null) return [];
    const text = (n: number) => (label === "Possession" ? `${n}%` : String(n));
    return [
      {
        label,
        away: text(away),
        home: text(home),
        share: away + home === 0 ? 0.5 : away / (away + home),
      },
    ];
  });
}

const COLUMNS: ReadonlyArray<readonly [label: string, keys: ReadonlyArray<string>]> = [
  ["G", ["goals_scored"]],
  ["A", ["assists"]],
  ["SH", ["shots_on_target", "shots_off_target", "shots_blocked"]],
  ["SOT", ["shots_on_target"]],
  ["YC", ["yellow_cards"]],
  ["RC", RED_CARDS],
];

const POSITIONS = [
  ["forward", "Forwards"],
  ["midfielder", "Midfielders"],
  ["defender", "Defenders"],
  ["goalkeeper", "Goalkeepers"],
] as const;

/** Who X lists: the starters and whoever came on. */
const played = (p: EngineSoccerPlayer) => p.starter || (sum(p.stats, ["substituted_in"]) ?? 0) > 0;

/** X groups by position when every player has one, else into Starting XI and Substitutes. */
function groupsOf(players: ReadonlyArray<EngineSoccerPlayer>) {
  const listed = players.filter(played);
  const groups = listed.every((p) => p.position !== null)
    ? POSITIONS.map(([position, title]) => ({
        title,
        players: listed.filter((p) => p.position === position),
      }))
    : [
        { title: "Starting XI", players: listed.filter((p) => p.starter) },
        { title: "Substitutes", players: listed.filter((p) => !p.starter) },
      ];
  return groups.filter((g) => g.players.length > 0);
}

function BoxScore({ game }: { readonly game: EngineGame }) {
  const sides = sidesOf(game);
  const [side, setSide] = useState<Side>(sides[0]);
  const soccer = game.soccer;
  if (soccer === undefined || !sides.some((s) => soccer[s].players.some(played))) return null;
  const groups = groupsOf(soccer[side].players);
  return (
    <section data-x="box-score" className="border-b border-border">
      <h3 className="px-4 pt-3 pb-2 text-[20px] font-extrabold">Box Score</h3>
      <div role="group" aria-label="Team" className="flex gap-2 px-4 pb-3">
        {sides.map((s) => (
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
      {/* One table, a row group per position, so X's columns line up down the side. */}
      <div role="region" aria-label="Players" tabIndex={0} className="overflow-x-auto">
        <table aria-label="Players" className="w-full border-collapse whitespace-nowrap">
          {groups.map((g) => (
            <tbody key={g.title} aria-label={g.title}>
              <tr className="border-t border-border text-[13px] text-muted-foreground">
                <th scope="colgroup" className="px-4 py-2 text-left font-bold text-foreground">
                  {g.title}
                </th>
                {COLUMNS.map(([label]) => (
                  <th key={label} scope="col" className="px-2 py-2 text-right font-normal">
                    {label}
                  </th>
                ))}
              </tr>
              {g.players.map((p) => (
                <tr key={p.playerId} className="border-t border-border">
                  <th scope="row" className="px-4 py-2 text-left text-[15px] font-semibold">
                    {p.jersey === null ? null : (
                      <span className="mr-2 font-mono text-[13px] font-normal text-muted-foreground">
                        {p.jersey}
                      </span>
                    )}
                    {p.name}
                  </th>
                  {COLUMNS.map(([label, keys]) => (
                    <td
                      key={label}
                      className="px-2 py-2 text-right font-mono text-[13px] tabular-nums"
                    >
                      {sum(p.stats, keys) ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

const LEADERS = [
  ["Goals", ["goals_scored"]],
  ["Assists", ["assists"]],
  ["Shots", ["shots_on_target", "shots_off_target", "shots_blocked"]],
] as const;

/** Each side's leader per stat: the most, above zero, the first on a tie. */
function leaderOf(players: ReadonlyArray<EngineSoccerPlayer>, keys: ReadonlyArray<string>) {
  return players.reduce<{ name: string; value: number } | null>((top, p) => {
    const value = sum(p.stats, keys) ?? 0;
    return value > (top?.value ?? 0) ? { name: p.name, value } : top;
  }, null);
}

function Leaders({ game }: { readonly game: EngineGame }) {
  const soccer = game.soccer;
  if (soccer === undefined) return null;
  const sides = sidesOf(game);
  const rows = LEADERS.flatMap(([title, keys]) => {
    const [first, second] = sides.map((s) => leaderOf(soccer[s].players.filter(played), keys));
    return first == null && second == null ? [] : [{ title, first, second }];
  });
  if (rows.length === 0) return null;
  const who = (l: ReturnType<typeof leaderOf> | undefined, end?: boolean) => (
    <span className={`min-w-0 ${end === true ? "text-right" : "text-left"}`}>
      <span className="block truncate">{l?.name ?? "–"}</span>
      <span className="block font-bold">{l == null ? "" : l.value}</span>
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
            className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2 text-[15px]"
          >
            {who(r.first)}
            <span className="text-[13px] text-muted-foreground">{r.title}</span>
            {who(r.second, true)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Managers({ game }: { readonly game: EngineGame }) {
  const soccer = game.soccer;
  const [first, second] = sidesOf(game);
  if (soccer === undefined || (soccer[first].manager === null && soccer[second].manager === null))
    return null;
  return (
    <section data-x="coaching-staff" className="border-b border-border pb-3">
      <h3 className="px-4 pt-3 pb-2 text-[20px] font-extrabold">Coaching staff</h3>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2 text-[15px]">
        <span>{soccer[first].manager ?? "–"}</span>
        <span className="text-[13px] text-muted-foreground">Manager</span>
        <span className="text-right">{soccer[second].manager ?? "–"}</span>
      </div>
    </section>
  );
}

/** X's live and full-time Stats tab for a soccer match. */
export function SoccerGameStats({ game }: { readonly game: EngineGame }) {
  return (
    <div data-x="game-stats">
      {TEAM_GROUPS.map((g) => (
        <StatComparison
          key={g.section}
          game={game}
          rows={teamRows(game, g.rows)}
          title={g.title}
          section={g.section}
        />
      ))}
      <BoxScore game={game} />
      <Leaders game={game} />
      <Managers game={game} />
      <GameInfo game={game} />
    </div>
  );
}
