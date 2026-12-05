import * as Schema from "effect/Schema";

/**
 * Who keeps the service process alive. The service learns it from
 * XTEND_SUPERVISOR, which the desktop sets on a child it spawned and the unit
 * `xtend service install` writes sets for its OS; anything else (pnpm dev, a shell) is "none".
 */
export const ServiceSupervisor = Schema.Literals([
  "child",
  "launchd",
  "systemd",
  "schtasks",
  "none",
]);
export type ServiceSupervisor = typeof ServiceSupervisor.Type;
/** The supervisors `xtend service install` can register with, one per OS. */
export type OsSupervisor = Exclude<ServiceSupervisor, "child" | "none">;

/** The names `xtend service install` registers the service under, per OS. */
export const LAUNCHD_LABEL = "com.xtend.service";
export const SYSTEMD_UNIT = "xtend.service";
export const WINDOWS_TASK = "Xtend";

/**
 * The OS supervisor for this platform and the command that exits 0 once the service is
 * registered with it. The CLI's status and the desktop's probe both ask it, so they agree.
 */
export const osServiceQuery = (
  platform: string,
  uid: number,
):
  | {
      readonly supervisor: OsSupervisor;
      readonly command: string;
      readonly args: ReadonlyArray<string>;
    }
  | undefined =>
  platform === "darwin"
    ? {
        supervisor: "launchd",
        command: "launchctl",
        args: ["print", `gui/${uid}/${LAUNCHD_LABEL}`],
      }
    : platform === "linux"
      ? {
          supervisor: "systemd",
          command: "systemctl",
          args: ["--user", "is-enabled", "--quiet", SYSTEMD_UNIT],
        }
      : platform === "win32"
        ? {
            supervisor: "schtasks",
            command: "schtasks",
            args: ["/Query", "/TN", WINDOWS_TASK],
          }
        : undefined;

export const ServerInfo = Schema.Struct({
  name: Schema.Literal("xtend"),
  version: Schema.String,
  /** Where the service keeps its state; the UI shows it in Settings. */
  baseDir: Schema.String,
  /** Interface the service bound; loopback unless --host was given. */
  host: Schema.String,
  supervisor: ServiceSupervisor,
});
export type ServerInfo = typeof ServerInfo.Type;

export const HEALTH_PATH = "/api/health";

/** `GET HEALTH_PATH`: answered without a token and readable from any origin. */
export const ServiceHealth = Schema.Struct({
  name: Schema.Literal("xtend"),
  version: Schema.String,
  supervisor: ServiceSupervisor,
});
export type ServiceHealth = typeof ServiceHealth.Type;
