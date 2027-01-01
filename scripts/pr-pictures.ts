// A pull request that changes what a screen looks like shows it before and after. CI runs this on
// the merge commit it checks out, with the description in PR_BODY.
import * as NodeChildProcess from "node:child_process";

// Files that only draw: any change to one can be seen.
const DRAWING = /^apps\/(?:web|marketing)\/.*\.(?:css|html|svg|png|jpe?g|webp)$/;
// Files that draw and decide, where only some lines are seen.
const MIXED = /^apps\/web\/src\/(?!.*\.(?:test|gen)\.).*\.tsx$|^apps\/marketing\/src\/main\.ts$/;
// A line of those that is seen: a tag (`Array<Foo>` is not one), a class, a style, or a sentence.
const SEEN = [
  /(?:^|[^\w.])<\/?[A-Za-z>]/,
  /\b(?:className|style)=/,
  /(?:^|["'`>])\s*[A-Z][\w’',.!?]* [\w$]/,
];
const COMMENT = /^\s*(?:\/\/|\/?\*|\{\/\*)/;

/** The files in a `git diff -U0` whose change can be seen. A file that only moved has no changed lines. */
export function screensIn(diff: string): ReadonlyArray<string> {
  return diff
    .split(/^diff --git a\/.* b\//m)
    .slice(1)
    .flatMap((file) => {
      const [path = "", ...rest] = file.split("\n");
      const lines = rest
        .slice(rest.findIndex((line) => line.startsWith("@@")))
        .filter((line) => /^[+-]/.test(line))
        .map((line) => line.slice(1));
      const seen = DRAWING.test(path)
        ? lines.length > 0 || rest.some((line) => line.startsWith("Binary files"))
        : MIXED.test(path) &&
          lines.some((line) => !COMMENT.test(line) && SEEN.some((pattern) => pattern.test(line)));
      return seen ? [path] : [];
    });
}

const PICTURE =
  /!\[[^\]]*\]\(|<(?:img|video)\b|https:\/\/\S+\.(?:gif|mov|mp4|webm)\b|https:\/\/github\.com\/user-attachments\/assets\//i;
const SAME = /(?:^[^\w\n]*|[.!?] +)nothing looks different[^\S\n]*(?:\.|$)/im;

/** Whether Verification shows a screen before and after, or says that it looks the same. */
export function provesLook(body: string): boolean {
  // A comment nobody closed hides the rest of the page.
  const written = body.replaceAll("\r", "").replaceAll(/<!--[\s\S]*?(?:-->|$)/g, "");
  const proof = (written.split(/^## Verification[ \t]*$/im)[1] ?? "").split(/^##? /m)[0] ?? "";
  if (SAME.test(proof)) return true;
  // Tests "failed before" and "pass after" all over Verification, so the words count only as a
  // picture's: in its own line, in the line above it, or starting a line.
  const lines = proof.split("\n").filter((line) => /\w|!\[/.test(line));
  const pictures = lines.map((line) => PICTURE.test(line));
  const labels = lines
    .filter(
      (line, at) => pictures[at] || pictures[at + 1] || /^[\W_]*(?:before|after)\b/i.test(line),
    )
    .join("\n");
  return pictures.includes(true) && /\bbefore\b/i.test(labels) && /\bafter\b/i.test(labels);
}

if (import.meta.main) {
  // CI checks out the merge into main, so its first parent is main without the pull request.
  const diff = NodeChildProcess.execFileSync(
    "git",
    "-c core.quotePath=false diff -U0 -w -M --src-prefix=a/ --dst-prefix=b/ HEAD^1 HEAD -- apps".split(
      " ",
    ),
    { encoding: "utf8", maxBuffer: 1024 ** 3 },
  );
  const screens = screensIn(diff);
  if (screens.length > 0 && !provesLook(process.env["PR_BODY"] ?? "")) {
    const more = screens.length > 5 ? ` and ${screens.length - 5} more` : "";
    console.error(
      `This changes ${screens.slice(0, 5).join(", ")}${more}.
Under "## Verification", show the screen before and after, in pictures or a recording, and label them "Before" and "After". Take them with "pnpm capture --label before" and "--label after": made-up data only, this repo is public.
For a new screen, write "Before: there was no such screen." If nothing looks different, write "Nothing looks different." on its own line.`,
    );
    process.exitCode = 1;
  }
}
