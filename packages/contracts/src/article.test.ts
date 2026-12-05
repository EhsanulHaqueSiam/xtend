import { describe, expect, it } from "vite-plus/test";

import type { EngineArticleBlock } from "./desktop.ts";

import {
  articleApiMediaBlocker,
  articleBlocker,
  articleWords,
  copyLeavesOut,
  fromReaderBlocks,
  parseArticle,
  readInline,
  serializeArticle,
  toContentState,
  toSessionParts,
  writeInline,
} from "./article.ts";

const BODY = [
  "# What we changed",
  "We cut the **middle** plan and *moved* its ~~two~~ best [features](https://example.com/f).",
  "> If a buyer has to compare, they stop to think.",
  "- Starter: $19",
  "- Team: $49",
  "1. First",
  "2. Second",
  "\\# not a heading",
].join("\n\n");

describe("article body", () => {
  it("reads and writes every block X's editor makes, back to the same blocks", () => {
    const blocks = parseArticle(
      `${BODY}\n\n---\n\n\`\`\`ts\nconst a = 1;\n\`\`\`\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n$$\nx^2\n$$\n\nhttps://x.com/jon/status/123\n\n![A [big] chart](media:2)\n\n![](https://media.giphy.com/a.gif)\n\n![Ha](https://media.giphy.com/b.gif "giphy_b cats \\"best\\"")\n\n<https://e.com/a>\n\n\\![not](media:1)`,
    );
    expect(blocks.map((b) => b.kind)).toEqual([
      "heading",
      "body",
      "quote",
      "bullet",
      "bullet",
      "number",
      "number",
      "body",
      "divider",
      "code",
      "markdown",
      "latex",
      "post",
      "media",
      "gif",
      "gif",
      "link",
      "body",
    ]);
    expect(blocks[7]).toEqual({ kind: "body", text: "# not a heading" });
    expect(blocks.slice(13)).toEqual([
      { kind: "media", set: 2, caption: "A [big] chart" },
      // Saved before Xtend kept X's search with it, so nothing can find it in X's GIF search.
      { kind: "gif", url: "https://media.giphy.com/a.gif", caption: "", pick: null },
      {
        kind: "gif",
        url: "https://media.giphy.com/b.gif",
        caption: "Ha",
        pick: { id: "giphy_b", query: 'cats "best"' },
      },
      { kind: "link", url: "https://e.com/a" },
      { kind: "body", text: "![not](media:1)" },
    ]);
    expect(parseArticle(serializeArticle(blocks))).toEqual(blocks);
  });

  it("reads X's three styles and links in code points, and leaves an unpaired mark as text", () => {
    expect(readInline("🙂 **big** 2*3 [x](https://e.com)")).toEqual({
      text: "🙂 big 2*3 x",
      styles: [{ offset: 2, length: 3, style: "Bold" }],
      links: [{ offset: 10, length: 1, url: "https://e.com" }],
    });
    const overlap = {
      text: "abcdefgh",
      styles: [
        { offset: 0, length: 5, style: "Bold" as const },
        { offset: 2, length: 6, style: "Italic" as const },
      ],
      links: [],
    };
    expect(readInline(writeInline(overlap))).toEqual(overlap);
  });

  it("keeps a link's own styles, and a style across a link's edge, through Markdown and back", () => {
    const bold = {
      text: "Read this now",
      styles: [{ offset: 0, length: 9, style: "Bold" as const }],
      links: [{ offset: 0, length: 9, url: "https://e.com" }],
    };
    expect(writeInline(bold)).toBe("[**Read this**](https://e.com) now");
    expect(readInline(writeInline(bold))).toEqual(bold);
    const crossing = {
      text: "a big link",
      styles: [{ offset: 2, length: 5, style: "Italic" as const }],
      links: [{ offset: 6, length: 4, url: "https://e.com" }],
    };
    expect(readInline(writeInline(crossing))).toEqual(crossing);
    expect(toContentState("[**Read**](https://e.com)").blocks[0]).toMatchObject({
      text: "Read",
      inline_style_ranges: [{ offset: 0, length: 4, style: "bold" }],
    });
  });

  it("gives X's API its Draft.js content state, atomic blocks as entities", () => {
    const state = toContentState(
      "Hi **you** [me](https://e.com)\n\n---\n\n```py\nx\n```\n\nhttps://x.com/jon/status/123",
    );
    expect(state.blocks[0]).toEqual({
      text: "Hi you me",
      type: "unstyled",
      inline_style_ranges: [{ offset: 3, length: 3, style: "bold" }],
      entity_ranges: [{ key: 0, offset: 7, length: 2 }],
    });
    expect(state.blocks.slice(1).map((b) => [b.type, b.entity_ranges[0]?.key])).toEqual([
      ["atomic", 1],
      ["atomic", 2],
      ["atomic", 3],
    ]);
    expect(state.entities.map((e) => [e.value.type, e.value.data])).toEqual([
      ["link", { url: "https://e.com" }],
      ["divider", {}],
      ["markdown", { markdown: "```py\nx\n```" }],
      ["post", { post_id: "123" }],
    ]);
  });

  it("sends a link preview as its link: a linked line to X's API and X's paste", () => {
    expect(toContentState("<https://e.com/a>")).toEqual({
      blocks: [
        {
          text: "https://e.com/a",
          type: "unstyled",
          inline_style_ranges: [],
          entity_ranges: [{ key: 0, offset: 0, length: 15 }],
        },
      ],
      entities: [
        {
          key: "0",
          value: { type: "link", mutability: "mutable", data: { url: "https://e.com/a" } },
        },
      ],
    });
    expect(toSessionParts("a\n\n<https://e.com/?q=1&b=2>", [])).toEqual([
      {
        kind: "paste",
        html: '<p>a</p><p><a href="https://e.com/?q=1&amp;b=2">https://e.com/?q=1&amp;b=2</a></p>',
      },
    ]);
  });

  it("fills X's editor with pastes of text and its Insert menu's media and GIFs, in order", () => {
    const paste = (html: string) => ({ kind: "paste", html });
    expect(toSessionParts("# T\n\n- a\n- b\n\n> q **b**", [])).toEqual([
      paste("<h1>T</h1><ul><li>a</li><li>b</li></ul><blockquote>q <strong>b</strong></blockquote>"),
    ]);
    expect(toSessionParts("a <b>&", [])).toEqual([paste("<p>a &lt;b&gt;&amp;</p>")]);
    // A set's files in their order; the cover (set 0) is not the body's.
    const media = [
      { blockIndex: 1, position: 1, path: "/m/b.png" },
      { blockIndex: 0, position: 0, path: "/m/cover.png" },
      { blockIndex: 1, position: 0, path: "/m/a.png" },
    ];
    expect(
      toSessionParts(
        '![Desk](media:1)\n\n- a\n- b\n\n![](https://media.giphy.com/b.gif "giphy_b cats")\n\nend',
        media,
      ),
    ).toEqual([
      { kind: "media", paths: ["/m/a.png", "/m/b.png"], caption: "Desk" },
      paste("<ul><li>a</li><li>b</li></ul>"),
      { kind: "gif", gif: { id: "giphy_b", query: "cats" }, caption: "" },
      paste("<p>end</p>"),
    ]);
    // X's paste drops other atomic blocks, and a GIF without X's search cannot be found again.
    expect(toSessionParts("a <b>&\n\n---", [])).toBeNull();
    expect(toSessionParts("![](https://media.giphy.com/a.gif)", [])).toBeNull();
  });

  it("gives X's API a photo set as its image entity, and refuses GIFs and videos there", () => {
    const sets = new Map([[1, [{ mediaId: "m1", category: "tweet_image" }]]]);
    expect(toContentState("![Desk](media:1)", sets)).toEqual({
      blocks: [
        {
          text: " ",
          type: "atomic",
          entity_ranges: [{ key: 0, offset: 0, length: 1 }],
          inline_style_ranges: [],
        },
      ],
      entities: [
        {
          key: "0",
          value: {
            type: "image",
            mutability: "immutable",
            data: {
              media_items: [{ media_id: "m1", media_category: "tweet_image" }],
              caption: "Desk",
            },
          },
        },
      ],
    });
    const image = { blockIndex: 1, kind: "image" as const };
    expect(articleApiMediaBlocker("![](media:1)", [image])).toBeNull();
    expect(articleApiMediaBlocker("![](media:1)", [{ ...image, kind: "video" }])).toContain(
      "Videos",
    );
    expect(
      articleApiMediaBlocker('![](https://media.giphy.com/b.gif "giphy_b cats")', []),
    ).toContain("GIFs");
  });

  it("copies an X Article's blocks into a draft body", () => {
    const body = fromReaderBlocks([
      {
        key: "a",
        type: "header-two",
        text: "Sub",
        styles: [],
        links: [],
        images: [],
        markdown: null,
      },
      {
        key: "b",
        type: "unstyled",
        text: "bold * star",
        styles: [{ offset: 0, length: 4, style: "Bold" }],
        links: [],
        images: [],
        markdown: null,
      },
      {
        key: "c",
        type: "atomic",
        text: " ",
        styles: [],
        links: [],
        images: [],
        markdown: "```js\n1\n```",
      },
    ]);
    expect(parseArticle(body)).toEqual([
      { kind: "subheading", text: "Sub" },
      { kind: "body", text: "**bold** \\* star" },
      { kind: "code", lang: "js", text: "1" },
    ]);
  });

  it("counts what Copy to Xtend leaves out of an X Article: its images, and atomic blocks with no Markdown", () => {
    const block = (extra: Partial<EngineArticleBlock>): EngineArticleBlock => ({
      key: "k",
      type: "atomic",
      text: " ",
      styles: [],
      links: [],
      images: [],
      markdown: null,
      ...extra,
    });
    const image = { url: "https://pbs.twimg.com/media/a.jpg", width: 1, height: 1 };
    expect(
      copyLeavesOut(
        [
          block({ type: "unstyled", text: "kept" }),
          block({ markdown: "| a |" }),
          block({ images: [image, image] }),
          block({}),
        ],
        null,
      ),
    ).toEqual({ cover: false, images: 2, blocks: 1 });
    // A text-only Article loses its cover too.
    expect(copyLeavesOut([block({ type: "unstyled", text: "kept" })], image.url)).toEqual({
      cover: true,
      images: 0,
      blocks: 0,
    });
  });

  it("says what X's Publish says, in X's order", () => {
    expect(articleBlocker("", "")).toBe(
      "Your Article needs a title and content before publishing.",
    );
    expect(articleBlocker("", "text")).toBe("Your Article needs a title before publishing.");
    expect(articleBlocker("T", "---")).toBe(
      "Your Article has a title, but needs content before publishing.",
    );
    expect(articleBlocker("x".repeat(101), "text")).toBe(
      "Your title is over the character limit. Shorten it, then publish.",
    );
    expect(articleBlocker("T", "x".repeat(25_001))).toBe(
      "Your Article is over the character limit. Shorten the body text, then publish.",
    );
    expect(articleWords(BODY)).toBe(34);
  });
});
