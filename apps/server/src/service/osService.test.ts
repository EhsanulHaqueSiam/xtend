import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { LAUNCHD_LABEL } from "@xtend/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import {
  apply,
  type Exec,
  installPlan,
  renderPlist,
  renderTask,
  renderUnit,
  taskArguments,
  uninstallPlan,
} from "./osService.ts";

const host = {
  homeDir: "/home/u",
  configHome: undefined,
  uid: 501,
  user: "PC\\u",
};
const input = {
  ...host,
  execPath: "/opt/node/bin/node",
  entry: "/opt/xtend/bin.mjs",
  electronAsNode: false,
  baseDir: "/home/u/.xtend",
  port: 4820,
  host: undefined,
  allowedOrigins: ["https://app.xtend.dev"],
};

it("renders a KeepAlive user agent with escaped arguments", () => {
  const plist = renderPlist({
    programArguments: ["/usr/local/bin/node", "/Apps/Xtend & Co/bin.mjs", "--base-dir", "/x"],
    baseDir: "/x",
    logPath: "/x/service.log",
    pathEnv: "/usr/bin:/bin",
    electronAsNode: false,
  });
  expect(plist).toContain(`<key>Label</key><string>${LAUNCHD_LABEL}</string>`);
  expect(plist).toContain("<string>/Apps/Xtend &amp; Co/bin.mjs</string>");
  expect(plist).toContain("<string>--base-dir</string>\n    <string>/x</string>");
  expect(plist).toContain("<key>XTEND_SUPERVISOR</key><string>launchd</string>");
  expect(plist).toContain("<key>KeepAlive</key><true/>");
  expect(plist).toContain("<key>StandardErrorPath</key><string>/x/service.log</string>");
  expect(plist).not.toContain("ELECTRON_RUN_AS_NODE");
});

it("runs the packaged app's Electron as Node, not as the app", () => {
  const plist = renderPlist({
    programArguments: ["/Applications/Xtend.app/Contents/MacOS/Xtend", "/x/bin.mjs"],
    baseDir: "/x",
    logPath: "/x/service.log",
    pathEnv: "/usr/bin:/bin",
    electronAsNode: true,
  });
  expect(plist).toContain("<key>ELECTRON_RUN_AS_NODE</key><string>1</string>");
});

it("renders a systemd user unit that restarts forever and keeps specifiers and $ literal", () => {
  const unit = renderUnit({
    programArguments: ["/opt/node", '/my "100%" $HOME/bin.mjs', "--port", "4820"],
    baseDir: "/x 50%",
    logPath: "/x/service.log",
    pathEnv: "/opt:/usr/bin",
    electronAsNode: true,
  });
  expect(unit).toContain(
    'ExecStart="/opt/node" "/my \\"100%%\\" $$HOME/bin.mjs" "--port" "4820"\n',
  );
  expect(unit).toContain("WorkingDirectory=/x 50%%\n");
  expect(unit).toContain('Environment="XTEND_SUPERVISOR=systemd"');
  expect(unit).toContain('Environment="PATH=/opt:/usr/bin"');
  expect(unit).toContain('Environment="ELECTRON_RUN_AS_NODE=1"');
  expect(unit).toContain("Restart=always\n");
  expect(unit).toContain("StartLimitIntervalSec=0\n");
  expect(unit).toContain("StandardError=append:/x/service.log\n");
  expect(unit).toContain("WantedBy=default.target\n");
});

it("renders a logon task for the user whose loop restarts the service with no window", () => {
  const task = {
    programArguments: ["C:\\Program Files\\Xtend\\Xtend.exe", "C:\\x\\bin.mjs", "--port", "4820"],
    baseDir: "C:\\Users\\u\\.xtend",
    logPath: "C:\\Users\\u\\.xtend\\service.log",
    electronAsNode: true,
    user: "PC\\u",
  };
  expect(taskArguments(task)).toBe(
    '--headless cmd.exe /d /s /c "set "XTEND_SUPERVISOR=schtasks"&& set "ELECTRON_RUN_AS_NODE=1"&& ' +
      'for /l %i in (0,0,1) do ("C:\\Program Files\\Xtend\\Xtend.exe" "C:\\x\\bin.mjs" "--port" "4820" ' +
      '>> "C:\\Users\\u\\.xtend\\service.log" 2>&1 & ping -n 6 127.0.0.1 > nul)"',
  );
  const xml = renderTask(task);
  expect(xml).toContain(
    "<LogonTrigger><Enabled>true</Enabled><UserId>PC\\u</UserId></LogonTrigger>",
  );
  // The default 72 h limit would stop the service on day three.
  expect(xml).toContain("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>");
  expect(xml).toContain("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>");
  expect(xml).toContain("<Arguments>--headless cmd.exe /d /s /c &quot;set &quot;XTEND_SUPERVISOR");
  expect(xml).toContain("2&gt;&amp;1");
});

it("plans each OS's install and uninstall with its own tool", () => {
  const commands = (steps: ReturnType<typeof installPlan>) =>
    steps.map((s) =>
      s.kind === "run"
        ? `${s.must ? "" : "?"}${s.command} ${s.args.join(" ")}`
        : `${s.kind} ${s.path}`,
    );

  expect(commands(installPlan({ ...input, platform: "darwin" }))).toEqual([
    "write /home/u/Library/LaunchAgents/com.xtend.service.plist",
    "?launchctl bootout gui/501/com.xtend.service",
    "launchctl bootstrap gui/501 /home/u/Library/LaunchAgents/com.xtend.service.plist",
  ]);
  expect(commands(installPlan({ ...input, platform: "linux", configHome: "/cfg" }))).toEqual([
    "write /cfg/systemd/user/xtend.service",
    "systemctl --user daemon-reload",
    "systemctl --user enable xtend.service",
    "systemctl --user restart xtend.service",
  ]);
  expect(commands(installPlan({ ...input, platform: "win32" }))).toEqual([
    "write /home/u/.xtend/service-task.xml",
    "?schtasks /End /TN Xtend",
    "schtasks /Create /TN Xtend /XML /home/u/.xtend/service-task.xml /F",
    "schtasks /Run /TN Xtend",
    "remove /home/u/.xtend/service-task.xml",
  ]);
  expect(installPlan({ ...input, platform: "freebsd" })).toEqual([]);

  expect(commands(uninstallPlan({ ...host, platform: "linux" }))).toEqual([
    "?systemctl --user disable --now xtend.service",
    "remove /home/u/.config/systemd/user/xtend.service",
    "?systemctl --user daemon-reload",
  ]);
  expect(commands(uninstallPlan({ ...host, platform: "win32" }))).toEqual([
    "?schtasks /End /TN Xtend",
    "?schtasks /Delete /TN Xtend /F",
  ]);

  const linux = installPlan({ ...input, platform: "linux" })[0];
  expect(linux?.kind === "write" && linux.data).toContain(
    'ExecStart="/opt/node/bin/node" "/opt/xtend/bin.mjs" "--base-dir" "/home/u/.xtend" "--port" "4820" "--allow-origin" "https://app.xtend.dev"',
  );
  const windows = installPlan({ ...input, platform: "win32" })[0];
  // schtasks reads the file as UTF-16 with a byte order mark.
  expect(
    windows?.kind === "write" && Buffer.from(windows.data).toString("utf16le").slice(0, 2),
  ).toBe("\ufeff<");
});

it.effect(
  "installs and removes a unit under the given config home, stopping at a failed command",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped();
      const ran: Array<string> = [];
      const exec =
        (fail?: string): Exec =>
        (command, args) => {
          ran.push(`${command} ${args.join(" ")}`);
          return args.includes(fail ?? "")
            ? { status: 1, stderr: "Failed to connect to bus\n" }
            : { status: 0, stderr: "" };
        };
      const where = {
        ...input,
        platform: "linux" as const,
        homeDir: root,
        configHome: `${root}/cfg`,
      };
      const unit = `${root}/cfg/systemd/user/xtend.service`;

      yield* apply(installPlan(where), exec());
      expect(yield* fs.readFileString(unit)).toContain("XTEND_SUPERVISOR=systemd");
      expect(ran).toHaveLength(3);

      const failed = yield* apply(installPlan(where), exec("daemon-reload")).pipe(Effect.flip);
      expect(failed.message).toBe(
        "systemctl --user daemon-reload failed: Failed to connect to bus",
      );
      expect(ran.slice(3)).toEqual(["systemctl --user daemon-reload"]);

      yield* apply(uninstallPlan(where), exec("disable"));
      expect(yield* fs.exists(unit)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
