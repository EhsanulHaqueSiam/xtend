import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

/** The build that ran before the last update, beside the AppImage it was replaced by. */
export const PREVIOUS_APPIMAGE = "Xtend-previous.AppImage";

/**
 * electron-updater deletes the running AppImage when it installs the next one, so this keeps it
 * first: a hard link, or a copy where the disk has none. Running the kept build is a rollback.
 */
export function keepPreviousAppImage(appImage: string) {
  const kept = NodePath.join(NodePath.dirname(appImage), PREVIOUS_APPIMAGE);
  if (appImage === kept) return;
  NodeFS.rmSync(kept, { force: true });
  try {
    NodeFS.linkSync(appImage, kept);
  } catch {
    NodeFS.copyFileSync(appImage, kept);
  }
}
