import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";

const script = fileURLToPath(new URL("./package.mjs", import.meta.url));
const { version } = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const sha = "a".repeat(40);
const bundle = "build/bundle";
const image = bundle + "/appimage/WarmSip_" + version + "_amd64.AppImage";
const deb = bundle + "/deb/WarmSip_" + version + "_amd64.deb";
const linuxOutput = "artifacts/linux-x64";
const outputName = "WarmSip_" + version + "_";

async function put(root, path, body = "synthetic installer") {
  const destination = join(root, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, body, { flag: "wx" });
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "warmsip-package-"));
  await put(root, "package.json", JSON.stringify({ version }));
  return root;
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
    env: { ...process.env, GITHUB_SHA: sha, WARMSIP_ARTIFACT_ROOT: "artifacts" },
  });
  if (result.error) throw result.error;
  return result;
}

function assertPackaged(result) {
  assert.equal(result.status, 0, result.stderr);
}

async function assertLinuxRejected(root, expectedError, target = bundle) {
  const result = run(root, "desktop", "linux-x64", target);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, expectedError);
  assert.deepEqual(await readdir(join(root, linuxOutput)), []);
}

function linkDirectory(root, source, destination) {
  return symlink(
    join(root, source),
    join(root, destination),
    process.platform === "win32" ? "junction" : "dir",
  );
}

test("Linux packaging ignores links and installer-like files inside bundle staging", async () => {
  const root = await fixture();
  await put(root, image, "final image");
  await put(root, deb, "final deb");
  await put(root, bundle + "/appimage/WarmSip.AppDir/old.AppImage");
  await put(root, bundle + "/deb/staging/old.deb");
  await linkDirectory(root, bundle + "/deb/staging", bundle + "/appimage/WarmSip.AppDir/link");

  assertPackaged(run(root, "desktop", "linux-x64", bundle));
  const output = join(root, linuxOutput);
  const outputImage = outputName + "linux-x64.AppImage";
  const outputDeb = outputName + "linux-x64.deb";
  assert.equal(await readFile(join(output, outputImage), "utf8"), "final image");
  assert.equal(await readFile(join(output, outputDeb), "utf8"), "final deb");
  const manifest = JSON.parse(await readFile(join(output, "build-linux-x64.json"), "utf8"));
  assert.equal(manifest.commit, sha);
  assert.equal(manifest.version, version);
  assert.deepEqual(manifest.files.sort(), [outputImage, outputDeb].sort());
});

test("Linux packaging rejects a final installer symlink even when its target is public", {
  skip: process.platform === "win32" && "Requires permission to create file symlinks",
}, async () => {
  const root = await fixture();
  const actual = bundle + "/deb/real-deb";
  await put(root, image);
  await put(root, actual);
  await symlink(join(root, actual), join(root, deb));
  await assertLinuxRejected(root, /Links are not package inputs/);
});

test("Linux packaging rejects a symlink at a final bundle directory", async () => {
  const root = await fixture();
  await put(root, image);
  await put(root, "actual/" + basename(deb));
  await linkDirectory(root, "actual", bundle + "/deb");
  await assertLinuxRejected(root, /Links are not package inputs/);
});

test("Linux packaging rejects a symlink at an ancestor of the bundle directory", async () => {
  const root = await fixture();
  await put(root, image);
  await put(root, deb);
  await linkDirectory(root, "build", "linked");
  await assertLinuxRejected(root, /Links are not package inputs/, "linked/bundle");
});

test("Linux packaging rejects paths outside the checkout and raw parent traversal", async () => {
  const root = await fixture();
  const outside = await fixture();
  await assertLinuxRejected(root, /Private or out-of-tree/, outside);
  await assertLinuxRejected(root, /Private or out-of-tree/, "build/staging/../bundle");
});

test("Linux packaging rejects a private bundle root and private candidate names", async () => {
  const root = await fixture();
  await assertLinuxRejected(root, /Private or out-of-tree/, "archive-input/bundle");
  await put(root, image);
  await put(root, bundle + "/deb/Protected-User-Data.deb");
  await assertLinuxRejected(root, /Private or out-of-tree/);
});

test("Linux packaging requires a final AppImage in the allowed directory", async () => {
  const root = await fixture();
  await put(root, deb);
  await put(root, dirname(image) + "/staging/" + basename(image));
  await assertLinuxRejected(root, /Expected one \.AppImage artifact, found 0/);
});

test("Linux packaging requires a final DEB in the allowed directory", async () => {
  const root = await fixture();
  await put(root, image);
  await mkdir(join(root, bundle, "deb"));
  await assertLinuxRejected(root, /Expected one \.deb artifact, found 0/);
});

test("Linux packaging rejects duplicate installers before copying either package", async () => {
  const root = await fixture();
  await put(root, image);
  await put(root, deb);
  await put(root, bundle + "/deb/other.deb");
  await assertLinuxRejected(root, /Expected one \.deb artifact, found 2/);
});

test("Linux packaging rejects a wrong version that contains the expected version as a substring", async () => {
  const root = await fixture();
  await put(root, image);
  await put(root, deb.replace("_amd64", "0_amd64"));
  await assertLinuxRejected(root, /Unexpected \.deb artifact name/);
});

test("Linux packaging rejects a directory masquerading as an installer", async () => {
  const root = await fixture();
  await put(root, image);
  await mkdir(join(root, deb), { recursive: true });
  await assertLinuxRejected(root, /Expected a regular \.deb artifact/);
});

test("Linux packaging rejects a FIFO masquerading as an installer", {
  skip: process.platform !== "linux" && "Uses the Linux mkfifo command",
}, async () => {
  const root = await fixture();
  await put(root, image);
  await mkdir(dirname(join(root, deb)), { recursive: true });
  execFileSync("mkfifo", [join(root, deb)]);
  await assertLinuxRejected(root, /Unsupported package input type/);
});

test("Linux packaging preserves existing output and leaves the other package absent", async () => {
  const root = await fixture();
  await put(root, image);
  await put(root, deb);
  const previous = outputName + "linux-x64.deb";
  await put(root, linuxOutput + "/" + previous, "existing package");
  const result = run(root, "desktop", "linux-x64", bundle);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /output directory must be empty/);
  assert.deepEqual(await readdir(join(root, linuxOutput)), [previous]);
  assert.equal(await readFile(join(root, linuxOutput, previous), "utf8"), "existing package");
});

for (const [platform, extension] of [
  ["windows-x64", ".exe"],
  ["macos-arm64", ".dmg"],
  ["macos-x64", ".dmg"],
]) {
  test(platform + " preserves recursive bundle discovery and output naming", async () => {
    const root = await fixture();
    await put(root, bundle + "/nested/" + outputName + "native" + extension);
    assertPackaged(run(root, "desktop", platform, bundle));
    assert.equal(
      await readFile(join(root, "artifacts", platform, outputName + platform + extension), "utf8"),
      "synthetic installer",
    );
  });
}

test("Android packages the debug APK under the versioned output name", async () => {
  const root = await fixture();
  await put(root, "android/app/build/outputs/apk/debug/app-debug.apk");
  assertPackaged(run(root, "android"));
  assert.equal(
    await readFile(join(root, "artifacts", "android", outputName + "android-debug.apk"), "utf8"),
    "synthetic installer",
  );
});

test("Web/PWA and Server ZIPs preserve their public entries and omit unselected files", async () => {
  const root = await fixture();
  for (const path of [
    "dist/index.html", "dist-server/server/index.js", "server/index.ts",
    "shared/domain.ts", "docs/RELEASE.md", "Dockerfile", "compose.yaml",
    ".dockerignore", ".env.example", "package-lock.json", "tsconfig.server.json", ".env",
  ]) await put(root, path, path);
  assertPackaged(run(root, "web"));
  const output = join(root, "artifacts", "web");
  const web = unzipSync(await readFile(join(output, outputName + "web-pwa.zip")));
  const server = unzipSync(await readFile(join(output, outputName + "server.zip")));
  assert.deepEqual(Object.keys(web).sort(), ["docs/RELEASE.md", "web/index.html"]);
  assert.deepEqual(Object.keys(server).sort(), [
    ".dockerignore", ".env.example", "Dockerfile", "compose.yaml",
    "dist-server/server/index.js", "docs/RELEASE.md", "package-lock.json",
    "package.json", "server/index.ts", "shared/domain.ts", "tsconfig.server.json",
  ]);
  assert.equal(strFromU8(web["web/index.html"]), "dist/index.html");
  assert.equal(strFromU8(server["dist-server/server/index.js"]), "dist-server/server/index.js");
});
