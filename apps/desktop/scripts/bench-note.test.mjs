import { expect, it } from "vite-plus/test";

import { releaseNote } from "./bench-note.mjs";

const round = (...oks) => ({
  checks: oks.map((ok, i) => ({ name: `check ${i}`, ok, detail: "@someone: 3 of X's cards" })),
});
const report = (runs, streak, extra = {}) => ({
  build: { version: "0.0.3-nightly.20261204.41", installed: true, platform: "linux", arch: "x64" },
  account: "4f1c2a",
  startedAt: "2026-12-04T09:12:00.000Z",
  flags: { runs: runs.length, pause: 300, only: null },
  runs,
  streak,
  bookmarks: { before: "1866000000000000001", after: "1866000000000000001" },
  ...extra,
});

it("names the build and the counts, never a check's detail, the account or a post", () => {
  const note = releaseNote(report([round(true, true), round(true, true), round(true, true)], 3));
  expect(note).toBe(
    "Engine bench: passed on Xtend 0.0.3-nightly.20261204.41 installed (linux x64), 3 of 3 rounds clean, 2/2 checks in the last, 2026-12-04.",
  );
  expect(note).not.toMatch(/@someone|4f1c2a|1866/);
});

it("fails a run whose last round broke a streak, or whose bookmark stayed", () => {
  expect(releaseNote(report([round(true, true), round(true, false)], 0))).toMatch(
    /^Engine bench: failed .* 1 of 2 rounds clean, 1\/2 checks in the last,/,
  );
  const kept = report([round(true)], 0, { bookmarks: { before: "1", after: "2" } });
  expect(releaseNote(kept)).toMatch(/failed .*; the bench's bookmark was not undone/);
  // A narrowed run says so, and a round that died before its first check counts for nothing.
  const narrow = report([round(true), { checks: [] }], 1, {
    flags: { runs: 1, pause: 0, only: "video" },
  });
  expect(releaseNote(narrow)).toMatch(
    /passed .*1\/1 checks in the last \(only checks matching "video"\)/,
  );
});
