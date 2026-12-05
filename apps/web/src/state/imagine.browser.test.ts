import { expect, it } from "vite-plus/test";

import { readImagine, xImagineSend } from "./imagine";
import { markXReady, registerXWebview, type XWebview } from "./x";

// X's Imagine (bundle.Imagine) as react-native-web draws it: a dialog with its pictures side by
// side in a clipped scroller moved to the one shown, X's progress pill on a picture being made,
// its Previous and Next, Download image, X's button for the picture, and its box.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZYAwAOS0D/WkLu/AAAAAASUVORK5CYII=";
const item = (inner: string) =>
  `<div style="flex: 0 0 400px; height: 300px; position: relative">${inner}</div>`;
const picture = (name: string) =>
  `<img alt="" src="${PNG}#${name}" style="width: 100%; height: 100%">`;
const pill = (text: string) =>
  `<div style="position: absolute; top: 50%; left: 50%"><div dir="auto">${text}</div></div>`;
const page = (items: ReadonlyArray<string>, at: number, rest: string) =>
  `<div role="dialog" aria-modal="true"><div style="display: flex"><button data-testid="app-bar-close" aria-label="Close">✕</button><img alt="" src="${PNG}#avatar" style="width: 40px; height: 40px"></div>
    <div style="width: 400px; overflow: hidden; position: relative"><div style="display: flex; transform: translateX(-${at * 400}px)">${items.join("")}</div>
      <button aria-label="Previous" style="position: absolute; left: 0; top: 50%">‹</button><button aria-label="Next" aria-disabled="true" style="position: absolute; right: 0; top: 50%">›</button></div>
    <div><div style="width: 40px; height: 40px; background-image: url(${PNG})"></div></div>
    ${rest}
  </div>`;
const actions = `<div><button aria-label="Download image">⤓</button><button aria-label="Create share link">🔗</button><div role="button" tabindex="0">Update Profile</div></div>`;
const box = (placeholder: string, readOnly = false) =>
  `<div><textarea placeholder="${placeholder}"${readOnly ? " readonly" : ""}></textarea><button>↑</button></div>`;

/** X's page in this document for one test. */
const drawX = (markup: string) => {
  document.body.innerHTML = markup;
  return { [Symbol.dispose]: () => document.body.replaceChildren() };
};
/** The engine on X's page in this document, at `path`: its scripts run here, as in X's page. */
const engineAt = (path: string) => {
  registerXWebview({
    loadURL: async () => {},
    getURL: () => `https://x.com${path}`,
    executeJavaScript: (code: string) =>
      Promise.resolve(
        new Function(`return ${code.replaceAll("location.pathname", JSON.stringify(path))}`)(),
      ),
  } as unknown as XWebview);
  markXReady();
};

it("reads the picture X's scroller shows, X's progress on it, its box's words and X's button for it", () => {
  using _x = drawX(
    page(
      [item(picture("photo")), item(picture("made") + pill("42%")), item(pill("Preparing..."))],
      1,
      actions + box("Edit image"),
    ),
  );
  expect(readImagine(document, "/i/imagine")).toEqual({
    path: "/i/imagine",
    prompt: "Edit image",
    busy: false,
    image: `${PNG}#made`,
    progress: "42%",
    line: null,
    retry: false,
    upgrade: false,
    previous: true,
    next: false,
    download: true,
    action: "Update Profile",
  });
});

it("reads X's words where Grok could not make a picture, with X's Upgrade now or Retry", () => {
  using _limit = drawX(
    page(
      [
        item(
          `<div><div dir="auto">You have reached the usage limit now, please come back later.</div><a href="/i/premium_sign_up" role="link">Upgrade now</a></div>`,
        ),
      ],
      0,
      box("Describe your image...", true),
    ),
  );
  expect(readImagine(document, "/i/imagine")).toMatchObject({
    prompt: "Describe your image...",
    busy: true,
    image: null,
    line: "You have reached the usage limit now, please come back later.",
    upgrade: true,
    retry: false,
    action: null,
  });
  using _lost = drawX(
    page(
      [
        item(
          `<div><svg></svg><div dir="auto">Network disconnected. Please try again.</div><button>Retry</button></div>`,
        ),
      ],
      0,
      box("Describe your image..."),
    ),
  );
  expect(readImagine(document, "/i/imagine")).toMatchObject({
    line: "Network disconnected. Please try again.",
    retry: true,
    upgrade: false,
  });
});

it("sends the user's words through X's own box with Enter, only on X's Imagine and only while X takes words", async () => {
  using _x = drawX(page([item("<div data-made></div>")], 0, box("Describe your image...")));
  const field = document.querySelector("textarea")!;
  const sent: Array<string> = [];
  // X's box sends on Enter, then shows its pill on the picture it makes.
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    sent.push(field.value);
    document.querySelector("[data-made]")!.innerHTML = pill("Preparing...");
  });
  engineAt("/home");
  expect(await xImagineSend("A lighthouse at dawn")).toBeNull();
  engineAt("/i/imagine");
  field.readOnly = true;
  expect(await xImagineSend("A lighthouse at dawn")).toBeNull();
  field.readOnly = false;
  expect(await xImagineSend("A lighthouse at dawn")).toBe("sent");
  expect(sent).toEqual(["A lighthouse at dawn"]);
});
