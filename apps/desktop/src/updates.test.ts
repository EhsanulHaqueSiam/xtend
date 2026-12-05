import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { expect, it, vi } from "vite-plus/test";

import type { UpdateState } from "./ipc/channels.ts";
import { developerIdSigned, devUpdateFeed, startUpdates, type Updater } from "./updates.ts";

/**
 * electron-updater's surface, driven by hand: `emit` plays its events, and with `hold` the next
 * check (with its download) stays running until `settle`.
 */
const fakeUpdater = () => {
  const handlers = new Map<string, (value: never) => void>();
  let checks = 0;
  let installs = 0;
  let held = false;
  let settle = () => {};
  const updater: Updater = {
    channel: null,
    allowPrerelease: false,
    allowDowngrade: false,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdates: () => {
      checks++;
      if (!held) return Promise.resolve(null);
      held = false;
      return new Promise((resolve) => (settle = () => resolve(null)));
    },
    quitAndInstall: () => void installs++,
    on: (event: string, cb: (value: never) => void) => void handlers.set(event, cb),
  };
  return {
    updater,
    emit: (event: string, value?: unknown) => handlers.get(event)?.(value as never),
    checks: () => checks,
    installs: () => installs,
    hold: () => void (held = true),
    settle: () => settle(),
  };
};

const start = (version: string, canInstall = true, fake = fakeUpdater()) => {
  const seen: Array<UpdateState> = [];
  const channelFile = NodePath.join(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "xtend-updates-")),
    "u.json",
  );
  const updates = startUpdates({
    updater: fake.updater,
    version,
    canInstall,
    channelFile,
    broadcast: (s) => seen.push(s),
    log: () => {},
  });
  return { ...fake, updates, seen, channelFile };
};

it("follows the build's own channel, downloads on Linux and restarts only once ready", () => {
  const run = start("0.0.3-nightly.20261030.7");
  expect(run.updater.channel).toBe("nightly");
  expect(run.updater.allowPrerelease).toBe(true);
  expect(run.checks()).toBe(1);

  run.updates.restart();
  expect(run.installs()).toBe(0);
  run.emit("update-available", { version: "0.0.3-nightly.20261030.9" });
  run.emit("download-progress", { percent: 41.6 });
  expect(run.updates.state).toMatchObject({ status: "downloading", percent: 42 });
  run.emit("update-downloaded", { version: "0.0.3-nightly.20261030.9" });
  expect(run.seen.at(-1)).toMatchObject({ status: "ready", next: "0.0.3-nightly.20261030.9" });
  run.updates.restart();
  expect(run.installs()).toBe(1);
  run.updates.stop();
});

it("links unsigned macOS builds to the release instead of downloading", () => {
  // codesign's word on an ad-hoc signed app, and on a Developer ID one.
  expect(developerIdSigned("Signature=adhoc\nTeamIdentifier=not set")).toBe(false);
  expect(
    developerIdSigned(
      "Authority=Developer ID Application: Example (TEAM123)\nAuthority=Developer ID Certification Authority",
    ),
  ).toBe(true);
  const run = start("0.0.2", false);
  expect(run.updater.channel).toBe("latest");
  expect(run.updater.autoDownload).toBe(false);
  run.emit("update-available", { version: "0.0.3" });
  expect(run.updates.state).toMatchObject({
    status: "available",
    url: "https://github.com/EhsanulHaqueSiam/xtend/releases/tag/v0.0.3",
  });
  run.updates.stop();
});

it("saves a channel switch, allows the step down to stable, and checks again", async () => {
  const run = start("0.0.3-nightly.20261030.7");
  run.updates.setChannel("stable");
  await vi.waitFor(() => expect(run.checks()).toBe(2));
  expect(run.updater.channel).toBe("latest");
  expect(run.updater.allowDowngrade).toBe(true);
  expect(JSON.parse(NodeFS.readFileSync(run.channelFile, "utf8"))).toEqual({ channel: "stable" });
  run.updates.stop();
});

it("drops what a running check finds for the old channel and switches once it settles", async () => {
  const fake = fakeUpdater();
  fake.hold();
  const run = start("0.0.3", true, fake);
  run.updates.setChannel("nightly");
  run.emit("update-available", { version: "0.0.4" });
  expect(run.updates.state.status).toBe("idle");
  expect(run.updater.channel).toBe("latest");

  run.settle();
  await vi.waitFor(() => expect(run.checks()).toBe(2));
  expect(run.updater.channel).toBe("nightly");
  run.updates.stop();
});

it("never readies a nightly that was downloading when the user switched to stable", async () => {
  const run = start("0.0.3");
  run.updates.setChannel("nightly");
  await vi.waitFor(() => expect(run.checks()).toBe(2));
  run.hold();
  run.updates.check();
  run.emit("update-available", { version: "0.0.4-nightly.20261030.9" });
  run.updates.setChannel("stable");
  run.emit("update-downloaded", { version: "0.0.4-nightly.20261030.9" });
  expect(run.updates.state.status).toBe("idle");
  expect(run.updater.autoInstallOnAppQuit).toBe(false);
  run.updates.restart();
  expect(run.installs()).toBe(0);

  run.settle();
  await vi.waitFor(() => expect(run.checks()).toBe(4));
  expect(run.updater.channel).toBe("latest");
  run.updates.stop();
});

it("takes a dev update feed only from a loopback http URL", () => {
  expect(devUpdateFeed("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000/");
  expect(devUpdateFeed("http://localhost:3000/feed")).toBe("http://localhost:3000/feed");
  expect(devUpdateFeed("https://example.com/feed")).toBeNull();
  expect(devUpdateFeed("http://192.168.1.2:3000")).toBeNull();
  expect(devUpdateFeed("not a url")).toBeNull();
  expect(devUpdateFeed(undefined)).toBeNull();
});
