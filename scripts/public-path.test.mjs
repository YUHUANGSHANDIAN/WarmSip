import { test } from "node:test";
import { strict as assert } from "node:assert";
import { assertPublicPath } from "./public-path.mjs";

test("rejects nested private files and paths outside the working tree", () => {
  for (const path of [
    "docs/.warmsip-local/report.md", "dist/archive-input/data",
    "public/backup.ZIP", "server/.env.local", "docs/WarmSip_Codex_notes.md",
    "dist/credentials.pem", "../outside",
  ]) assert.throws(() => assertPublicPath(path));
  for (const path of ["public/brand/icon.svg", "docs/CHANGELOG.md", "dist/assets/app.js"])
    assert.doesNotThrow(() => assertPublicPath(path));
});
