import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { expect, it } from "vite-plus/test";

import { keepPreviousAppImage, PREVIOUS_APPIMAGE } from "./rollback.ts";

it("keeps the running AppImage through the updater deleting it, and only the newest one", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "xtend-appimage-"));
  const kept = NodePath.join(dir, PREVIOUS_APPIMAGE);
  const install = (version: string) => {
    const file = NodePath.join(dir, `Xtend-${version}-x86_64.AppImage`);
    NodeFS.writeFileSync(file, version, { mode: 0o755 });
    return file;
  };
  const first = install("0.0.3-nightly.20261030.7");
  keepPreviousAppImage(first);
  // What electron-updater does next: unlink the running file, move the new one in beside it.
  NodeFS.unlinkSync(first);
  const second = install("0.0.3-nightly.20261030.9");
  expect(NodeFS.readFileSync(kept, "utf8")).toBe("0.0.3-nightly.20261030.7");
  expect(NodeFS.statSync(kept).mode & 0o111).not.toBe(0);

  keepPreviousAppImage(second);
  expect(NodeFS.readFileSync(kept, "utf8")).toBe("0.0.3-nightly.20261030.9");
  // Running the kept build itself leaves it be.
  keepPreviousAppImage(kept);
  expect(NodeFS.readFileSync(kept, "utf8")).toBe("0.0.3-nightly.20261030.9");
});
