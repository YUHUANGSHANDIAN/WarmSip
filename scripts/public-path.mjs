import { relative, isAbsolute, resolve, sep } from "node:path";

const privateName = /^(?:\.warmsip-local|\.git|archive-input|warmsiparchive.*|protected-user-data.*|invalid-partial-.*|warmsip_(?:codex_.*|\d+)\.md|.*-evidence|test-results|playwright-report|coverage|\.env(?:\..*)?|.*\.(?:zip|log|pfx|jks|key|pem|p12|keystore)|(?:local-bulk-cleanup-manual|manual-cleanup-result|github-actions-cleanup-manifest)\.json)$/i;

export function assertPublicPath(path) {
  const local = relative(process.cwd(), resolve(path));
  if (!local || isAbsolute(local) || local.split(sep).some(
    part => part === ".." || privateName.test(part)
  )) throw new Error("Private or out-of-tree path in package inputs");
}
