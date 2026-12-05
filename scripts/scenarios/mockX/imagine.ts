/**
 * Mock X's Imagine (bundle.Imagine) at /i/imagine, by the words and labels X's code gives it. Its
 * button for the picture is Update Profile when Edit profile's Edit with Imagine opened it (X's
 * route state names the source), else Compose post. Its controls write to `/__mock/imagine`.
 */

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** A made-up dusk sky for Grok's picture; X draws it from a blob (`data-mock-blob`). */
const PICTURE = `data:image/png;base64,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zkJ6f5YBoxe9pd6yewUNN1avA0YverPesq1Shpus1wCjF7276d2qY7jhen9+Qd8Cveht1Xvf4hF13HPuynoNMHrR25He+6vQ22X1/iIDRi9629Vb9sASi9f5XVCvA0Yvevest+zBKv616lJ6DTB60buXesu2lS0dzo+wXUTvKw4Yvejda71lD1WxpbDP9VaA0Yve9663bHvZMosNwX2l95UL+xboRe/70ftwakfZ8mGdRrtz1dCdaXobvXup95cZMHrR+/71PpJ6NPXYCu/x1BMrh9Y9marporcTeh0wetGLXkW9Bhi96EWvqN5XHTB60YteQb0VYPSiF72ael+9qE+BXvSiV1TvrzJg9KIXvXJ6HTB60YteRb0GGL3oRa+o3tccMHrRi15BvRVg9KIXvZp6X7u4T4Fe9KJXVO+vM2D0ohe9cnodMHrRi15FvQYYvehFr6je32TA6EUveuX0OmD0ohe9inoNMHrRi15Rvb+9pHeBXvSiV1SvA0YvetGrqNcAoxe96BXV+7saMHrRi15FvQYYvehFr6je1w0wetGLXk29r19aAUYvetGrqNcAoxe96BXV+/sMGL3oRa+cXgeMXvSiV1GvAUYvetErqvcNA4xe9KJXU+8bl/Uq0Ite9IrqNcDoRS96RfX+IQNGL3rRK6fXAaMXvehV1GuA0Yte9IrqfdMBoxe96BXUWwFGL3rRq6n3zct7FehFL3pF9f4xA0YvetErp9cBoxe96FXUa4DRi170iurd5YDRi170CuqtAKMXvejV1Lvrip4FetGLXlG9f8qA0Yte9MrpdcDoRS96FfUaYPSiF72iev+cAaMXveiV0+uA0Yte9CrqNcDoRS96RfX+5coKMHrRi15FvQYYvehFr6jev2bA6EUveuX0OmD0ohe9inoNMHrRi15RvW8ZYPSiF72aet+6qkeBXvSiV1SvAUYvetErqvdvGTB60YteOb0OGL3oRa+iXgOMXvSiV1Tv2wYYvehFr6bet6+uAKMXvehV1GuA0Yte9Irq/XsGjF70oldOrwNGL3rRq6jXAKMXvegV1fuOA0YvetErqLcCjF70oldT7zvXdC/Qi170iur9RwaMXvSiV06vA0YvetGrqNcAoxe96BXV+64DRi960SuotwKMXvSiV1Pvu9d2L9CLXvSK6v1nBoxe9KJXTq8DRi960auo1wCjF73oFdX7rxowetGLXkW9Bhi96EWvqN5/r+7+X4YBth8H2f10AAAAAElFTkSuQmCC`;

interface MockPicture {
  readonly id: string;
  /** The user's own photo X was opened with; else one Grok made from `prompt`. */
  readonly photo: string | null;
  readonly prompt: string;
  done: boolean;
}

/** What mock X's Imagine holds: its pictures, the one shown, and the one handed to Edit profile. */
export function createMockImagine() {
  let pictures: Array<MockPicture> = [];
  let made = 0;
  const imagine = {
    /** The picture X shows, by its place in the scroller. */
    active: 0,
    /** The upload Update Profile handed X's Edit profile, by media id, until its Save sends it. */
    picked: null as string | null,
    /** What X's controls asked for, in order: `generate <prompt>`, `update-profile <picture>`. */
    writes: [] as Array<string>,
    write: (body: Record<string, unknown>): { ok: boolean } => {
      const kind = String(body.kind);
      if (kind === "open") {
        pictures = [{ id: "photo", photo: String(body.photo), prompt: "", done: true }];
        imagine.active = 0;
      } else if (kind === "generate" && String(body.prompt).trim() !== "") {
        const prompt = String(body.prompt).trim();
        const next = [1, 2].map(() => ({ id: `made-${++made}`, photo: null, prompt, done: false }));
        imagine.active = pictures.length;
        pictures = [...pictures, ...next];
        imagine.writes.push(`generate ${prompt}`);
      } else if (kind === "finish") for (const p of pictures) p.done = true;
      else if (kind === "previous" || kind === "next")
        imagine.active = Math.max(
          0,
          Math.min(pictures.length - 1, imagine.active + (kind === "next" ? 1 : -1)),
        );
      else if (kind === "hand") {
        const shown = pictures[imagine.active];
        if (shown === undefined || !shown.done) return { ok: false };
        if (body.source === "profile") imagine.picked = `19500000000000009${imagine.active}`;
        imagine.writes.push(
          `${body.source === "profile" ? "update-profile" : "compose"} ${shown.id}`,
        );
        pictures = [];
        imagine.active = 0;
      } else if (kind === "saved") imagine.picked = null;
      else return { ok: false };
      return { ok: true };
    },
    /** X's Imagine for the route state's `source` ("profile" from Edit profile, else none). */
    page: (source: string | null) => {
      const item = (p: MockPicture) =>
        `<div class="imagine-item">${
          !p.done
            ? `<div class="imagine-grid"></div><div class="imagine-pill"><div>Preparing...</div></div>`
            : p.photo !== null
              ? `<img alt="" src="${esc(p.photo)}">`
              : `<img alt="" data-mock-blob="${PICTURE}">`
        }</div>`;
      const shown = pictures[imagine.active];
      const nav =
        pictures.length > 1
          ? `<button type="button" aria-label="Previous" data-mock-imagine="previous"${imagine.active === 0 ? " disabled" : ""}>‹</button><button type="button" aria-label="Next" data-mock-imagine="next"${imagine.active === pictures.length - 1 ? " disabled" : ""}>›</button>`
          : "";
      const thumbs = pictures
        .map(() => `<div class="imagine-thumb" style="background-image: url(${PICTURE})"></div>`)
        .join("");
      const actions =
        shown === undefined
          ? ""
          : `<div class="imagine-actions"><button type="button" aria-label="Download image" data-mock-imagine="download"${shown.done ? "" : " disabled"}>⤓</button><button type="button" aria-label="Create share link">🔗</button><button type="button" data-mock-imagine="hand"${shown.done ? "" : ' aria-disabled="true"'}>${source === "profile" ? "Update Profile" : "Compose post"}</button></div>`;
      return `<div data-mock-imagine-page><div class="imagine-scroller"><div class="imagine-track" style="transform: translateX(-${imagine.active * 100}%)">${pictures.map(item).join("")}${pictures.length === 0 ? `<div class="imagine-item"><div class="imagine-grid"></div></div>` : ""}</div>${nav}</div><div class="imagine-thumbs">${thumbs}</div>${actions}<div class="imagine-box"><textarea placeholder="${shown === undefined ? "Describe your image..." : "Edit image"}"></textarea><button type="button" data-mock-imagine="submit">↑</button></div></div>`;
    },
  };
  return imagine;
}
