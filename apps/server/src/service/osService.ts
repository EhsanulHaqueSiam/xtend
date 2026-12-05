// @effect-diagnostics nodeBuiltinImport:off -- launchctl, systemctl and schtasks are local binaries writing local files.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  LAUNCHD_LABEL,
  type OsSupervisor,
  osServiceQuery,
  SYSTEMD_UNIT,
  WINDOWS_TASK,
} from "@xtend/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

class ServiceInstallError extends Schema.TaggedError<ServiceInstallError>()("ServiceInstallError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

/** Where this OS keeps the unit, and who runs it. */
export interface Host {
  readonly platform: NodeJS.Platform;
  readonly homeDir: string;
  /** XDG_CONFIG_HOME; systemd reads user units from under it. */
  readonly configHome: string | undefined;
  readonly uid: number;
  /** `DOMAIN\user` on Windows: the scheduled task's logon trigger and principal. */
  readonly user: string;
}

export interface InstallInput extends Host {
  /** The runtime: node, or the packaged app's Electron run as Node. */
  readonly execPath: string;
  /** The service's entry script, e.g. `bin.mjs`. */
  readonly entry: string;
  readonly electronAsNode: boolean;
  readonly baseDir: string;
  readonly port: number;
  readonly host: string | undefined;
  readonly allowedOrigins: ReadonlyArray<string>;
}

/** One step of an install or uninstall; plans are data so tests read them without running them. */
export type Step =
  | { readonly kind: "write"; readonly path: string; readonly data: string | Uint8Array }
  | { readonly kind: "remove"; readonly path: string }
  | {
      readonly kind: "run";
      readonly command: string;
      readonly args: ReadonlyArray<string>;
      /** A failed run stops the plan; the rest are best effort (stopping what may not run). */
      readonly must: boolean;
    };

export type Exec = (
  command: string,
  args: ReadonlyArray<string>,
) => { readonly status: number | null; readonly stderr: string; readonly error?: Error };

const unsupported = (platform: string) =>
  new ServiceInstallError({
    detail: `no service supervisor for ${platform}: Xtend installs a launchd agent on macOS, a systemd user unit on Linux and a scheduled task on Windows. Run \`xtend\` under your own supervisor instead.`,
  });

const plistPath = (host: Host) =>
  NodePath.join(host.homeDir, "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`);
const systemdPath = (host: Host) =>
  NodePath.join(
    host.configHome || NodePath.join(host.homeDir, ".config"),
    "systemd",
    "user",
    SYSTEMD_UNIT,
  );

/** The file the OS reads the service from; a Windows task lives in the Task Scheduler instead. */
const unitPath = (host: Host): string | undefined =>
  host.platform === "darwin"
    ? plistPath(host)
    : host.platform === "linux"
      ? systemdPath(host)
      : undefined;

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface PlistInput {
  /** Program plus arguments, e.g. [node, bin.mjs, "--base-dir", dir]. */
  readonly programArguments: ReadonlyArray<string>;
  readonly baseDir: string;
  readonly logPath: string;
  /** PATH for the service so `treg` and `node` resolve under launchd's bare environment. */
  readonly pathEnv: string;
  /** The program is Electron run as Node (the packaged app's binary); without the flag launchd opens the app. */
  readonly electronAsNode: boolean;
}

/** A launchd user agent that keeps the service up and restarts it after a crash or login. */
export const renderPlist = (input: PlistInput): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${input.programArguments.map((a) => `    <string>${escapeXml(a)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key><string>${escapeXml(input.baseDir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>XTEND_SUPERVISOR</key><string>launchd</string>
    <key>PATH</key><string>${escapeXml(input.pathEnv)}</string>${input.electronAsNode ? "\n    <key>ELECTRON_RUN_AS_NODE</key><string>1</string>" : ""}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>${escapeXml(input.logPath)}</string>
  <key>StandardErrorPath</key><string>${escapeXml(input.logPath)}</string>
</dict>
</plist>
`;

// systemd expands % specifiers everywhere and $ in ExecStart; doubling keeps a path literal.
const systemdLiteral = (s: string) => s.replace(/%/g, "%%");
const systemdArg = (s: string) =>
  `"${systemdLiteral(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "$$$$")}"`;

/** A systemd user unit that starts with the user's session and restarts the service whenever it exits. */
export const renderUnit = (input: PlistInput): string => `[Unit]
Description=Xtend service
StartLimitIntervalSec=0

[Service]
ExecStart=${input.programArguments.map(systemdArg).join(" ")}
WorkingDirectory=${systemdLiteral(input.baseDir)}
Environment=${systemdArg("XTEND_SUPERVISOR=systemd")}
Environment=${systemdArg(`PATH=${input.pathEnv}`)}${input.electronAsNode ? `\nEnvironment=${systemdArg("ELECTRON_RUN_AS_NODE=1")}` : ""}
Restart=always
RestartSec=5
StandardOutput=append:${systemdLiteral(input.logPath)}
StandardError=append:${systemdLiteral(input.logPath)}

[Install]
WantedBy=default.target
`;

/** Windows hands the task the user's own environment, so no PATH. */
export type TaskInput = Omit<PlistInput, "pathEnv"> & { readonly user: string };

/**
 * The cmd line the scheduled task runs: a loop that restarts the service 5 s after it exits
 * (Task Scheduler's own restart covers only a failed launch), under a console with no window.
 * shortcut: a path holding `%NAME%` would expand in cmd; quote it with ^ if one ever does.
 */
export const taskArguments = (input: TaskInput): string => {
  const env = [
    "XTEND_SUPERVISOR=schtasks",
    ...(input.electronAsNode ? ["ELECTRON_RUN_AS_NODE=1"] : []),
  ];
  const program = input.programArguments.map((a) => `"${a}"`).join(" ");
  return `--headless cmd.exe /d /s /c "${env.map((e) => `set "${e}"&& `).join("")}for /l %i in (0,0,1) do (${program} >> "${input.logPath}" 2>&1 & ping -n 6 127.0.0.1 > nul)"`;
};

/** A Task Scheduler task that starts the service at the user's logon and never times it out. */
export const renderTask = (input: TaskInput): string => `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Keeps the Xtend service running with the app closed.</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger><Enabled>true</Enabled><UserId>${escapeXml(input.user)}</UserId></LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${escapeXml(input.user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>conhost.exe</Command>
      <Arguments>${escapeXml(taskArguments(input))}</Arguments>
      <WorkingDirectory>${escapeXml(input.baseDir)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;

const serviceArgs = (input: InstallInput) => [
  input.execPath,
  input.entry,
  "--base-dir",
  input.baseDir,
  "--port",
  String(input.port),
  ...(input.host === undefined ? [] : ["--host", input.host]),
  ...input.allowedOrigins.flatMap((origin) => ["--allow-origin", origin]),
];

const run = (command: string, args: ReadonlyArray<string>, must = true): Step => ({
  kind: "run",
  command,
  args,
  must,
});

/** Writes the unit for this OS and (re)starts it; an installed one is replaced. */
export const installPlan = (input: InstallInput): ReadonlyArray<Step> => {
  const common = {
    programArguments: serviceArgs(input),
    baseDir: input.baseDir,
    logPath: NodePath.join(input.baseDir, "service.log"),
    electronAsNode: input.electronAsNode,
  };
  const binDir = NodePath.dirname(input.execPath);
  switch (input.platform) {
    case "darwin": {
      const file = plistPath(input);
      const domain = `gui/${input.uid}`;
      return [
        {
          kind: "write",
          path: file,
          data: renderPlist({
            ...common,
            pathEnv: `${binDir}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`,
          }),
        },
        run("launchctl", ["bootout", `${domain}/${LAUNCHD_LABEL}`], false),
        run("launchctl", ["bootstrap", domain, file]),
      ];
    }
    case "linux":
      return [
        {
          kind: "write",
          path: systemdPath(input),
          data: renderUnit({ ...common, pathEnv: `${binDir}:/usr/local/bin:/usr/bin:/bin` }),
        },
        run("systemctl", ["--user", "daemon-reload"]),
        run("systemctl", ["--user", "enable", SYSTEMD_UNIT]),
        run("systemctl", ["--user", "restart", SYSTEMD_UNIT]),
      ];
    case "win32": {
      // schtasks /XML wants UTF-16 with a byte order mark.
      const file = NodePath.join(input.baseDir, "service-task.xml");
      return [
        {
          kind: "write",
          path: file,
          data: Buffer.from(`﻿${renderTask({ ...common, user: input.user })}`, "utf16le"),
        },
        run("schtasks", ["/End", "/TN", WINDOWS_TASK], false),
        run("schtasks", ["/Create", "/TN", WINDOWS_TASK, "/XML", file, "/F"]),
        run("schtasks", ["/Run", "/TN", WINDOWS_TASK]),
        { kind: "remove", path: file },
      ];
    }
    default:
      return [];
  }
};

/** Stops the service and removes the unit; nothing installed is not an error. */
export const uninstallPlan = (host: Host): ReadonlyArray<Step> => {
  switch (host.platform) {
    case "darwin":
      return [
        run("launchctl", ["bootout", `gui/${host.uid}/${LAUNCHD_LABEL}`], false),
        { kind: "remove", path: plistPath(host) },
      ];
    case "linux":
      return [
        run("systemctl", ["--user", "disable", "--now", SYSTEMD_UNIT], false),
        { kind: "remove", path: systemdPath(host) },
        run("systemctl", ["--user", "daemon-reload"], false),
      ];
    case "win32":
      return [
        run("schtasks", ["/End", "/TN", WINDOWS_TASK], false),
        run("schtasks", ["/Delete", "/TN", WINDOWS_TASK, "/F"], false),
      ];
    default:
      return [];
  }
};

/** Runs a plan in order; the first `must` command that fails stops it with what the tool said. */
export const apply = Effect.fn("OsService.apply")(function* (
  steps: ReadonlyArray<Step>,
  exec: Exec,
) {
  for (const step of steps) {
    switch (step.kind) {
      case "write":
        yield* Effect.sync(() => {
          NodeFS.mkdirSync(NodePath.dirname(step.path), { recursive: true });
          NodeFS.writeFileSync(step.path, step.data);
        });
        break;
      case "remove":
        yield* Effect.sync(() => NodeFS.rmSync(step.path, { force: true }));
        break;
      case "run": {
        const result = yield* Effect.sync(() => exec(step.command, step.args));
        if (step.must && result.status !== 0)
          return yield* new ServiceInstallError({
            detail: `${step.command} ${step.args.join(" ")} failed: ${result.error?.message ?? result.stderr.trim()}`,
          });
      }
    }
  }
});

const spawnExec: Exec = (command, args) =>
  NodeChildProcess.spawnSync(command, args, { encoding: "utf8", windowsHide: true });

const thisHost = (): Host => {
  const user = NodeOS.userInfo().username;
  return {
    platform: process.platform,
    homeDir: NodeOS.homedir(),
    configHome: process.env.XDG_CONFIG_HOME,
    uid: NodeOS.userInfo().uid,
    user: process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${user}` : user,
  };
};

const mechanism = (supervisor: OsSupervisor, host: Host) =>
  supervisor === "launchd"
    ? `launchd agent ${unitPath(host)}`
    : supervisor === "systemd"
      ? `systemd user unit ${unitPath(host)}`
      : `scheduled task ${WINDOWS_TASK}`;

export interface ServiceOptions {
  readonly baseDir: string;
  readonly port: number;
  readonly host: string | undefined;
  readonly allowedOrigins: ReadonlyArray<string>;
}

/** Installs this binary as the OS service with these flags; returns what it installed. */
export const install = Effect.fn("OsService.install")(function* (options: ServiceOptions) {
  const host = thisHost();
  const query = osServiceQuery(host.platform, host.uid);
  if (query === undefined) return yield* unsupported(host.platform);
  // The AppImage mounts itself somewhere new on every start, so a unit pointing into it breaks.
  if (process.env.APPIMAGE !== undefined)
    return yield* new ServiceInstallError({
      detail:
        "the AppImage's files move each time it starts; install the service from the CLI package (xtend-cli-*.tgz) instead",
    });
  yield* apply(
    installPlan({
      ...host,
      ...options,
      execPath: process.execPath,
      entry: NodePath.resolve(process.argv[1] ?? ""),
      electronAsNode: process.versions["electron"] !== undefined,
    }),
    spawnExec,
  );
  return mechanism(query.supervisor, host);
});

/** Whether a unit is on disk (or registered, on Windows) and whether the OS supervisor has it. */
export const status = () => {
  const host = thisHost();
  const query = osServiceQuery(host.platform, host.uid);
  if (query === undefined) return undefined;
  const loaded = spawnExec(query.command, query.args).status === 0;
  const file = unitPath(host);
  return {
    supervisor: query.supervisor,
    mechanism: mechanism(query.supervisor, host),
    installed: file === undefined ? loaded : NodeFS.existsSync(file),
    loaded,
  };
};

export type Status = NonNullable<ReturnType<typeof status>>;

/** Stops and removes the OS service; false when there was none. */
export const uninstall = Effect.fn("OsService.uninstall")(function* () {
  const host = thisHost();
  const before = status();
  if (before === undefined) return yield* unsupported(host.platform);
  yield* apply(uninstallPlan(host), spawnExec);
  return before.installed;
});
