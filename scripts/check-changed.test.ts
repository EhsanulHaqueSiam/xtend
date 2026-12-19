import { expect, it } from "vite-plus/test";

import { cacheKey, closestBase, defaultConcurrency, planSteps } from "./check-changed.ts";

const packages = [
  { dir: "apps/server", name: "xtend" },
  { dir: "apps/web", name: "@xtend/web" },
  { dir: "packages/contracts", name: "@xtend/contracts" },
  { dir: "scripts", name: "@xtend/scripts" },
];
const plan = (
  changed: ReadonlyArray<string>,
  listing: Record<string, ReadonlyArray<string>> = {},
) =>
  planSteps({
    changed,
    present: changed,
    packages,
    beside: (dir) => listing[dir] ?? [],
    concurrency: 4,
  });
const names = (changed: ReadonlyArray<string>, listing?: Record<string, ReadonlyArray<string>>) =>
  plan(changed, listing).steps.map((s) => s.name);

it("sizes the budget by cores and memory, never below one", () => {
  expect(defaultConcurrency(10, 16 * 1024 ** 3)).toBe(2);
  expect(defaultConcurrency(32, 128 * 1024 ** 3)).toBe(16);
  expect(defaultConcurrency(1, 1024 ** 3)).toBe(1);
});

it("compares with the remote main the branch is fewest commits past", () => {
  const remotes = [
    { ref: "origin/main", base: "a", ahead: 7 },
    { ref: "fork/main", base: "b", ahead: 2 },
    { ref: "gone/main", base: undefined, ahead: Infinity },
  ];
  expect(closestBase(remotes)?.ref).toBe("fork/main");
  expect(closestBase([{ ref: "gone/main", base: undefined, ahead: Infinity }])).toBeUndefined();
});

it("formats docs alone, and lints, typechecks and tests what a code change reaches", () => {
  expect(names(["docs/operations/00_development.md"])).toEqual(["format"]);
  expect(
    names(["apps/web/src/state/x.ts"], {
      "apps/web/src/state": ["x.ts", "x.test.ts", "y.test.ts"],
    }),
  ).toEqual(["format", "lint", "knip", "typecheck (2 packages)", "test @xtend/web"]);
  // The scripts package imports app source by path, so an app change typechecks it too; a script
  // change typechecks and tests only the scripts package.
  expect(names(["scripts/dev-ps.ts"], { scripts: ["dev-ps.test.ts"] })).toEqual([
    "format",
    "lint",
    "knip",
    "typecheck (1 packages)",
    "test @xtend/scripts",
  ]);
  const web = plan(["apps/web/src/state/x.ts"], { "apps/web/src/state": ["x.test.ts"] });
  expect(web.steps.at(-1)).toMatchObject({
    cwd: "apps/web",
    args: ["exec", "vp", "test", "run", "src/state/x.test.ts"],
    serial: true,
  });
  expect(web.ciAlso).toEqual(["full test suites", "e2e journeys", "build", "desktop smoke"]);
});

it("lints every file when a rule or the lint config changes", () => {
  expect(names(["vite.config.ts"])).toContain("lint (rules changed: every file)");
  expect(names(["oxlint-plugin-xtend/rules/no-test-in-loop.ts"])).toContain(
    "lint (rules changed: every file)",
  );
});

it("checks the lockfile and patches only when a dependency file changed", () => {
  expect(names(["pnpm-lock.yaml"])[0]).toBe("lockfile and patches");
  expect(names(["patches/@effect__vitest@4.0.5.patch"])[0]).toBe("lockfile and patches");
  expect(names(["apps/web/package.json"])[0]).toBe("lockfile and patches");
  expect(names(["apps/web/src/state/x.ts"])).not.toContain("lockfile and patches");
});

it("runs the payload budgets whenever the service is reached", () => {
  expect(plan(["apps/server/src/ws.ts"]).tests).toContain("apps/server/src/payloads.test.ts");
  expect(plan(["apps/web/src/state/x.ts"]).tests).not.toContain("apps/server/src/payloads.test.ts");
});

it("runs the post queue's tear test when the queue, treg or spend code changes", () => {
  for (const file of [
    "apps/server/src/compose/Scheduler.tear.ts",
    "apps/server/src/compose/DraftStore.ts",
    "apps/server/src/x/Treg.ts",
    "apps/server/src/x/XClient.ts",
    "apps/server/src/budget/Budget.ts",
    "apps/server/src/settings/SettingsStore.ts",
  ])
    expect(names([file])).toContain("tear xtend");
  expect(names(["apps/server/src/settings/TokenCipher.ts"])).not.toContain("tear xtend");
  expect(names(["apps/server/src/xray.ts"])).not.toContain("tear xtend");
});

it("keys the cache on every part, in order", () => {
  expect(cacheKey(["a", "b"])).toBe(cacheKey(["a", "b"]));
  expect(cacheKey(["a", "b"])).not.toBe(cacheKey(["b", "a"]));
  expect(cacheKey(["ab"])).not.toBe(cacheKey(["a", "b"]));
  expect(cacheKey([new Uint8Array([1])])).not.toBe(cacheKey([new Uint8Array([2])]));
});
