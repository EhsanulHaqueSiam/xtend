/**
 * The line a release carries for an engine bench run on its installed build. Only the build, the
 * machine and pass counts: a check's detail can name the account's posts and people, and the
 * release is public. It starts with "Engine bench:", the line the release workflow leaves for it.
 */
export function releaseNote(report) {
  const rounds = report.runs.filter((r) => r.checks.length > 0);
  const last = rounds.at(-1);
  const passed = last?.checks.filter((c) => c.ok).length ?? 0;
  const clean = rounds.filter((r) => r.checks.every((c) => c.ok)).length;
  const only = report.flags.only === null ? "" : ` (only checks matching "${report.flags.only}")`;
  const bookmarks =
    report.bookmarks !== null && report.bookmarks.before !== report.bookmarks.after
      ? "; the bench's bookmark was not undone"
      : "";
  return (
    `Engine bench: ${report.streak === report.flags.runs ? "passed" : "failed"} ` +
    `on Xtend ${report.build.version} installed (${report.build.platform} ${report.build.arch}), ` +
    `${clean} of ${rounds.length} rounds clean, ${passed}/${last?.checks.length ?? 0} checks in the last${only}${bookmarks}, ` +
    `${report.startedAt.slice(0, 10)}.`
  );
}
