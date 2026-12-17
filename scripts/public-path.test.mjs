import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertPublicEntry, assertPublicPath } from "./public-path.mjs";

test("rejects nested private files and paths outside the working tree", () => {
  for (const path of [
    "docs/.warmsip-local/report.md", "dist/archive-input/data",
    "public/backup.ZIP", "server/.env.local", "docs/WarmSip_Codex_notes.md",
    "dist/credentials.pem", "../outside",
    "docs/nested/wArMsIp_PrOjEcT_bAcKgRoUnD_Mock.MD", "docs/WarmSip_004_notes.md",
    "public\\nested\\.WARMSIP-LOCAL\\report.md", "public/billing_mock.png",
    "docs/sub/../release.md", "C:\\outside\\file.txt", "docs/.env.example",
  ]) assert.throws(() => assertPublicPath(path));
  for (const path of ["public/brand/icon.svg", "docs/CHANGELOG.md", "dist/assets/app.js", ".env.example"])
    assert.doesNotThrow(() => assertPublicPath(path));
});

test("refuses a link at either the package root or a parent of an input", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "warmsip-public-path-"));
  const root = join(sandbox, "checkout");
  const outside = join(sandbox, "outside");
  await mkdir(root);
  await mkdir(outside);
  await writeFile(join(outside, "sample.txt"), "synthetic fixture");
  await symlink(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(assertPublicEntry("linked", root), /Links/);
  await assert.rejects(assertPublicEntry("linked/sample.txt", root), /Links/);
});
