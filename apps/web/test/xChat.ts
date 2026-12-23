/**
 * X's chat embed's passcode screens and conversation info, in X's markup as its public code draws
 * them (abs.twimg.com/x-web/xchat/embed: share-sheet-dialog for the passcode, isStringUnion for
 * the info, settings for its list rows), for tests that read or press them.
 */

export const icon = (name: string) => `<svg data-icon="${name}"></svg>`;

// X's passcode screens (the embed's share-sheet-dialog, as x.com drew them on 2026-12-23): a title
// over its line, then one input over a box per digit, which X fills with the digit (Create,
// Confirm) or a dot. The input itself stays empty.
export const pinScreen = (title: string, held: string, dots: boolean, after = "") =>
  `<div class="flex-col items-center"><div class="size-16">${icon("icon-password")}</div><div class="mt-6"><div><div data-testid="pin-title">${title}</div></div><div class="min-h-5"><div><div>A personal key that secures your messages.</div></div></div></div><div class="mt-8"><div class="relative" role="group" aria-label="Passcode" data-testid="pin-code-input-container"><div aria-hidden="true">${[
    0, 1, 2, 3,
  ]
    .map(
      (i) =>
        `<div class="grid">${held[i] === undefined ? "" : `<span><span>${dots ? "" : held[i]}</span></span>`}</div>`,
    )
    .join(
      "",
    )}<span style="translate: calc(${held.length} * (100% + var(--pin-gap)))"></span></div><input inputmode="numeric" type="text" value="" aria-label="Digit ${Math.min(held.length, 3) + 1} of 4"><span class="sr-only" aria-live="polite">Digit ${Math.min(held.length, 3) + 1} of 4</span></div></div>${after}</div>`;
export const WELCOME = `<div class="max-w-sm"><span data-testid="pin-onboarding-title">Welcome to the new X Chat</span><div class="gap-6">${[
  [
    "icon-dms-lock",
    "End-to-End Encryption",
    "Messages are end-to-end encrypted across all your devices.",
  ],
  [
    "icon-passcode",
    "Set Passcode",
    "In order to secure your messages, you’ll need to set up a passcode.",
  ],
]
  .map(
    ([name, title, line]) =>
      `<div class="flex-row"><div class="h-8 w-8">${icon(name!)}</div><div class="flex-col"><span>${title}</span><span>${line}</span></div></div>`,
  )
  .join("")}</div><button data-testid="pin-onboarding-setup-now">Create Passcode</button></div>`;

// X's conversation info (the embed's isStringUnion bundle): a dialog titled out of sight, whose
// pages start with a header (Back first), and whose rows are X's list buttons.
const listRow = (
  label: string,
  value: string | null,
  leading = "",
  trailing = icon("icon-chevron-right-sm"),
) =>
  `<li><button type="button">${leading === "" ? "" : `<span data-slot="xds-list-leading">${icon(leading)}</span>`}<span data-slot="xds-list-label">${label}</span><span class="flex">${value === null ? "" : `<span class="text-subtext2"><span class="truncate">${value}</span></span>`}${trailing === "" ? "" : `<span class="text-tertiary">${trailing}</span>`}</span></button></li>`;
export const infoDialog = (page: string) =>
  `<div role="dialog" aria-labelledby="info-title"><h2 id="info-title" class="sr-only">Conversation info</h2><div class="relative">${page}</div></div>`;
const round = (label: string, name: string, attrs = "") =>
  `<div class="items-center gap-3"><button type="button" aria-label="${label}"${attrs}>${icon(name)}</button><span>${label}</span></div>`;
export const INFO = `<div class="overflow-y-auto"><div class="sticky"><button aria-label="Back">${icon("icon-arrow-left")}</button><div class="gap-1"><button aria-label="Edit nickname">${icon("icon-edit")}</button></div></div><div class="pb-6"><div class="h-24 w-24"><img src="https://pbs.twimg.com/profile_images/1/a.jpg"></div><div class="gap-1"><span>Ann</span><span>@ann</span></div></div><div class="p-4"><div class="gap-12"><div class="justify-center">${round("Voice", "icon-phone-stroke")}${round("Video", "icon-camera-video-stroke", " disabled")}<div class="items-center gap-3"><a href="https://x.com/ann" aria-label="Profile">${icon("icon-people2-stroke")}</a><span>Profile</span></div>${round("More", "icon-more", ' aria-haspopup="dialog" aria-expanded="false"')}</div><div class="gap-6"><ul role="list">${listRow("Disappearing Messages", "Off", "icon-chat-bubble-temp")}${listRow("Safety Number", "Unverified", "icon-lock-stroke")}</ul></div></div></div></div>`;
export const subPage = (title: string, right: string, body: string) =>
  `<div class="overflow-hidden"><div class="h-16"><button aria-label="Back">${icon("icon-arrow-left")}</button><div class="flex-1"><span>${title}</span></div>${right}</div>${body}</div>`;
export const VANISHING = subPage(
  "Set disappearing messages",
  '<div class="w-9"></div>',
  `<div class="py-6"><div class="items-center gap-6"><div class="gap-3">${icon("icon-stopwatch")}<span>After messages in this chat get read, they will vanish after the selected time below.</span></div><ul role="list">${listRow("None", null, "", "")}${listRow("1 hour", null, "", icon("icon-checkmark"))}${listRow("1 day", null, "", "")}</ul></div></div>`,
);
export const safety = (groups: string) =>
  subPage(
    "Safety number",
    '<div class="w-9"></div>',
    `<div class="items-center gap-6"><ul role="list"><li><div class="p-2"><div class="h-[180px]"><svg></svg></div><div class="gap-1">${groups}</div></div></li></ul><div class="px-4"><span>To verify end-to-end encryption with Ann, compare numbers above with their device. </span></div><button type="button">Mark as verified</button></div>`,
  );
export const SAFETY = safety(
  ["12345 67890 11111 22222", "33333 44444 55555 66666", "77777 88888 99999 00001"]
    .map(
      (line) =>
        `<div class="flex">${line
          .split(" ")
          .map((g) => `<span>${g}</span>`)
          .join("")}</div>`,
    )
    .join(""),
);
export const nickname = (value: string, saving = true) =>
  subPage(
    "Nickname",
    `<button type="button"${saving ? "" : " disabled"}>Save</button>`,
    `<div class="py-6"><div class="gap-6"><div class="rounded">${icon("icon-information-circle")}<span>Nicknames are end-to-end encrypted and visible only to you.</span></div><div class="gap-2"><span>Nickname</span><div><input placeholder="Nickname" value="${value}"></div><span>12</span></div><button type="button">Remove nickname</button></div></div>`,
  );
export const CONFIRM = `<div role="dialog" aria-labelledby="c-title" aria-describedby="c-text"><h2 id="c-title">Block Messages</h2><p id="c-text">They will no longer be able to send you message requests or messages.</p><button>Cancel</button><button>Confirm</button></div>`;

/**
 * X's passcode field as X's page keeps it: the digits in X's own state, applied a moment after
 * each keystroke as X's store answers, and drawn as dots in its boxes.
 */
export const pinField = (root: ShadowRoot) => {
  let pin = "";
  const take = (next: string) =>
    setTimeout(() => {
      pin = next;
      draw();
    }, 30);
  const draw = () => {
    root.innerHTML = pinScreen("Enter Passcode", pin, true);
    const input = root.querySelector("input")!;
    input.addEventListener("input", () => {
      const typed = input.value;
      input.value = "";
      if (/^\d$/.test(typed) && pin.length < 4) take(pin + typed);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Backspace") take(pin.slice(0, -1));
    });
  };
  draw();
  return { pin: () => pin };
};
