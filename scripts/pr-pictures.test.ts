import { expect, it } from "vite-plus/test";

import { provesLook, screensIn } from "./pr-pictures.ts";

/** What `git diff -U0` says of one file. */
const changed = (path: string, ...lines: ReadonlyArray<string>) =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    ...lines,
    "",
  ].join("\n");
const CARD = "apps/web/src/components/library/Card.tsx";

it.each([
  ["markup", changed(CARD, "-  <p>{name}</p>", "+  <h2>{name}</h2>")],
  ["a class", changed(CARD, '+  className={busy ? "quiet" : "loud"}')],
  ["a sentence", changed(CARD, "+      : `Saved. Go back to ${from}.`;")],
  ["a sentence on its own line", changed(CARD, "+          Nothing is saved yet.")],
  ["a stylesheet", changed("apps/web/src/index.css", "+  gap: 8px;")],
  ["the public site", changed("apps/marketing/index.html", "+<p>Free</p>")],
  [
    "a picture",
    "diff --git a/apps/web/public/icon.png b/apps/web/public/icon.png\nBinary files a/x and b/x differ\n",
  ],
])("sees that %s changes a screen", (_, diff) => {
  expect(screensIn(diff)).toHaveLength(1);
});

it.each([
  ["what a press does", changed(CARD, "-    forget();", "+    void load<Post>(id);")],
  ["an import", changed(CARD, '+import { open } from "../../open.ts";')],
  ["a comment", changed(CARD, '+  // A <p> that says "Not yet here" waits.')],
  ["a test", changed("apps/web/src/components/Card.browser.test.tsx", "+  <Card />")],
  ["the route tree", changed("apps/web/src/routeTree.gen.ts", "+  <Card />")],
  ["the server", changed("apps/server/src/index.ts", '+  return "<p>Hello</p>";')],
  [
    "a file that only moved",
    `diff --git a/apps/web/src/Card.tsx b/${CARD}\nsimilarity index 100%\nrename from apps/web/src/Card.tsx\n`,
  ],
])("sees no screen change in %s", (_, diff) => {
  expect(screensIn(diff)).toEqual([]);
});

const body = (text: string) =>
  `## Change\n\nBefore and after lunch.\n\n## Verification\n\n${text}\n`;

it.each([
  ["a picture of both", "![Home before and after](https://example.com/1.png)"],
  [
    "a picture for each",
    "Before:\n\n![Home](https://example.com/1.png)\n\nAfter:\n\n![Home](https://example.com/2.png)",
  ],
  [
    "two in a table",
    "| Before | After |\n| --- | --- |\n| ![](https://example.com/1.png) | ![](https://example.com/2.png) |",
  ],
  ["a recording", "Before and after:\n\nhttps://github.com/user-attachments/assets/6691cec0-e42d"],
  [
    "a new screen",
    "Before: there was no such screen.\n\nAfter:\n\n![It](https://example.com/1.png)",
  ],
  ["no visible change", "- 12 tests pass.\n- Nothing looks different."],
])("takes %s", (_, text) => {
  expect(provesLook(body(text))).toBe(true);
});

it.each([
  ["no picture", body("It failed before and passes after.")],
  [
    "only how it looks now",
    body("- It failed before.\n- It passes after.\n\nHome:\n\n![Home](https://example.com/1.png)"),
  ],
  [
    "pictures under another heading",
    `![Before and after](https://example.com/1.png)\n\n${body("12 tests pass.")}`,
  ],
  ["only the template's hint", body("<!-- or write:\nNothing looks different. -->")],
  ["a hint nobody closed", body("<!-- ![Before and after](https://example.com/1.png)")],
  ["half an answer", body("Nothing looks different on a desktop.")],
])("refuses %s", (_, text) => {
  expect(provesLook(text)).toBe(false);
});
