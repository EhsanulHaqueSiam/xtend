// macOS's own SQLite, which Bun opens by default, is built without extension loading, and the
// service's SQLite client asks for it: tear's model tests need Homebrew's (`brew install sqlite`).
import * as NodeFS from "node:fs";

import { Database } from "bun:sqlite";

const LIBRARIES = [
  "/opt/homebrew/opt/sqlite/lib/libsqlite3.dylib",
  "/usr/local/opt/sqlite/lib/libsqlite3.dylib",
];

if (process.platform === "darwin") {
  const library = LIBRARIES.find((path) => NodeFS.existsSync(path));
  if (library !== undefined) Database.setCustomSQLite(library);
}
