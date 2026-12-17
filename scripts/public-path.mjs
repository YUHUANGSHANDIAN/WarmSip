import { relative, isAbsolute, resolve, sep, win32 } from "node:path";
import { lstat, realpath } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const privateName = /^(?:\.warmsip-local|\.git|archive-input|warmsiparchive.*|protected-user-data.*|invalid-partial-.*|warmsip_(?:codex_.*|project_background_.*|\d+(?:_.*)?)\.md|.*-evidence|test-results|playwright-report|coverage|\.env(?:\..*)?|(?:billing|invoice|账单)[_-].*\.(?:png|jpg|jpeg|webp|pdf)|.*\.(?:zip|log|pfx|jks|key|pem|p12|keystore|bak)|(?:local-bulk-cleanup-manual|manual-cleanup-result|github-actions-cleanup-manifest)\.json)$/i;

export function assertPublicPath(path, root = process.cwd()) {
  const parts = path.split(/[/\\]/);
  const file = resolve(root, path.replaceAll("\\", sep));
  const local = relative(root, file);
  if (
    !local || isAbsolute(local) || (win32.isAbsolute(path) && !isAbsolute(path)) ||
    parts.includes("..") || local.split(sep).includes("..") ||
    (local !== ".env.example" && local.split(sep).some((part) => privateName.test(part)))
  ) throw new Error("Private or out-of-tree path in package inputs");
  return file;
}

export async function assertPublicEntry(path, root = process.cwd()) {
  const file = assertPublicPath(path, root);
  const info = await lstat(file);
  const canonicalRoot = await realpath(root);
  const expected = resolve(canonicalRoot, relative(root, file));
  if (info.isSymbolicLink() || relative(expected, await realpath(file)))
    throw new Error("Links are not package inputs");
  if (!info.isFile() && !info.isDirectory())
    throw new Error("Unsupported package input type");
  return info;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const entries = execFileSync("git", ["ls-files", "--stage", "-z"], { encoding: "utf8" });
  for (const entry of entries.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    const mode = entry.slice(0, 6);
    if (mode !== "100644" && mode !== "100755")
      throw new Error("Non-regular Git entry in public source");
    await assertPublicEntry(entry.slice(tab + 1));
  }
  console.info("Public source paths passed");
}
