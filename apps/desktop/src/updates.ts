import * as NodeFS from "node:fs";

import type { UpdateChannel, UpdateState, UpdateStatus } from "./ipc/channels.ts";

/** Nightlies are `X.Y.Z-nightly.YYYYMMDD.N` (see .github/workflows/release-desktop.yml). */
const isNightly = (version: string) => /-nightly\./.test(version);

/** A build follows the channel it came from until the user picks the other one. */
export const defaultChannel = (version: string): UpdateChannel =>
  isNightly(version) ? "nightly" : "stable";

const releaseUrl = (version: string) =>
  `https://github.com/EhsanulHaqueSiam/xtend/releases/tag/v${version}`;

/** The saved channel, or the build's own; a missing or garbled file is the build's. */
const readChannel = (file: string, version: string): UpdateChannel => {
  try {
    const saved: unknown = JSON.parse(NodeFS.readFileSync(file, "utf8"));
    if (typeof saved === "object" && saved !== null && "channel" in saved) {
      if (saved.channel === "stable" || saved.channel === "nightly") return saved.channel;
    }
  } catch {}
  return defaultChannel(version);
};

/** The slice of electron-updater this module drives, so tests can stand in for it. */
export interface Updater {
  channel: string | null;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null>;
  quitAndInstall(): void;
  on(
    event: "update-available" | "update-downloaded",
    cb: (info: { version: string }) => void,
  ): void;
  on(event: "update-not-available", cb: () => void): void;
  on(event: "download-progress", cb: (progress: { percent: number }) => void): void;
  on(event: "error", cb: (error: Error) => void): void;
}

/**
 * Dev only: `XTEND_UPDATE_FEED=http://127.0.0.1:<port>` (scripts/mock-update-server.ts) points an
 * unpackaged build at a local feed, so the update states show without publishing. Loopback only.
 */
export const devUpdateFeed = (value: string | undefined): string | null => {
  if (value === undefined || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    ? url.href
    : null;
};

const HOUR_MS = 60 * 60 * 1000;

/** Whether `codesign -dvv` (its stderr) names a Developer ID signature, which Squirrel.Mac needs. */
export const developerIdSigned = (codesign: string) =>
  /^Authority=Developer ID Application:/m.test(codesign);

/**
 * Background updates, the way T3 Code's desktop does them: a stable and a nightly channel off
 * GitHub Releases, a check at start and every hour, and the app shows "Restart to update" once a
 * build is downloaded. Squirrel.Mac installs only into an app signed with a Developer ID, so an
 * unsigned macOS build (`canInstall` false) links to the release instead of downloading.
 */
export function startUpdates(options: {
  readonly updater: Updater;
  readonly version: string;
  readonly canInstall: boolean;
  readonly channelFile: string;
  readonly broadcast: (state: UpdateState) => void;
  readonly log: (message: string, detail?: unknown) => void;
  /** Runs once a build is downloaded, before anything can install it. */
  readonly beforeInstall?: () => void;
}) {
  const { updater, version, canInstall } = options;
  let channel = readChannel(options.channelFile, version);
  let state: UpdateState = { channel, version, status: "idle" };
  const set = (next: UpdateStatus) => {
    state = { ...next, channel, version };
    options.broadcast(state);
  };
  // The channel the updater is set up for. Until a switch is applied its events are the old
  // channel's, and are dropped.
  let applied = channel;
  const report = (next: UpdateStatus) => {
    if (applied === channel) set(next);
  };

  const configure = () => {
    applied = channel;
    // electron-updater calls stable "latest"; nightly also needs prereleases in view.
    updater.channel = channel === "nightly" ? "nightly" : "latest";
    updater.allowPrerelease = channel === "nightly";
    // Leaving nightly for stable is a step down in version; the user asked for it.
    updater.allowDowngrade = channel === "stable" && isNightly(version);
    updater.autoDownload = canInstall;
  };
  configure();

  updater.on("update-available", (info) =>
    report(
      canInstall
        ? { status: "downloading", next: info.version, percent: 0 }
        : { status: "available", next: info.version, url: releaseUrl(info.version) },
    ),
  );
  updater.on("download-progress", (progress) => {
    if (state.status === "downloading")
      report({ status: "downloading", next: state.next, percent: Math.round(progress.percent) });
  });
  updater.on("update-downloaded", (info) => {
    try {
      options.beforeInstall?.();
    } catch (error) {
      options.log("previous build not kept", String(error));
    }
    report({ status: "ready", next: info.version });
  });
  updater.on("update-not-available", () => report({ status: "idle" }));
  updater.on("error", (error) => {
    options.log("updater", String(error));
    // A failed download leaves the running build in place: say so once, check again next hour.
    if (state.status !== "ready") report({ status: "error", message: error.message.slice(0, 200) });
  });

  // The running check and its download, settled either way.
  let busy: Promise<unknown> = Promise.resolve();
  const check = () => {
    if (applied !== channel || state.status === "ready" || state.status === "downloading") return;
    // The error listener already reported a rejection, of the check or of its download.
    busy = updater
      .checkForUpdates()
      .then((result) => result?.downloadPromise)
      .catch(() => {});
  };
  check();
  const timer = setInterval(check, HOUR_MS);

  return {
    get state() {
      return state;
    },
    check,
    setChannel: (next: UpdateChannel) => {
      if (next === channel) return;
      channel = next;
      try {
        NodeFS.writeFileSync(options.channelFile, JSON.stringify({ channel }));
      } catch (error) {
        options.log("update channel not saved", String(error));
      }
      // A build already fetched for the old channel must not install on quit; Restart still works.
      updater.autoInstallOnAppQuit = false;
      set({ status: "idle" });
      // electron-updater hands a new check the one already running, so switch once it settles.
      void busy.then(() => {
        configure();
        check();
      });
    },
    restart: () => {
      if (state.status === "ready") updater.quitAndInstall();
    },
    stop: () => clearInterval(timer),
  };
}
