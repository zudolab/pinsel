// Gate-1 step 1: a clean external install of the two Composer git specs
// Pinsel pins, in a temporary directory outside the repository, with nothing
// from this checkout: fresh lockfile, frozen reinstall, and an import of every
// public subpath Pinsel consumes. Prints a JSON summary.
// Usage: node scripts/verify/external-install.mjs
import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const root = JSON.parse(await readFile(path.join(repoRoot, "package.json"), "utf8"));
assert.equal(process.versions.node.split(".")[0], "24", "external consumer must run on Node 24.x");
const content = JSON.parse(await readFile(path.join(repoRoot, "packages/pinsel-content/package.json"), "utf8"));
const toolSpec = content.dependencies["zudo-composer"];
const contractSpec = content.dependencies["@zudo-composer/component-contract"];
assert.match(toolSpec, /^git\+https:\/\/github\.com\/Takazudo\/zudo-composer\.git#[0-9a-f]{40}$/, "zudo-composer must be pinned to a full git SHA");
assert.match(contractSpec, /^git\+https:\/\/github\.com\/Takazudo\/zudo-composer\.git#[0-9a-f]{40}$/, "component-contract must be pinned to a full git SHA");

const ui = JSON.parse(await readFile(path.join(repoRoot, "packages/pinsel-ui/package.json"), "utf8"));
for (const name of ["zudo-composer", "@zudo-composer/component-contract", "@takazudo/zfb"]) {
  assert.equal(ui.dependencies[name], content.dependencies[name], `Both importers must declare the same ${name}`);
}
const zfb = content.dependencies["@takazudo/zfb"];
assert.match(zfb, /^\d+\.\d+\.\d+$/, "The renderer peer must have an exact version");

// site-project provides types only and is exercised by the Pinsel typecheck.
/** @type {Record<string, string[]>} */
const exportsUsed = {
  "zudo-composer": ["startComposerDevServer"],
  "zudo-composer/config": ["defineComposerConfig"],
  "zudo-composer/vite": ["loadHostContext"],
  "zudo-composer/authoring": ["initializeAuthoringWorkspace", "captureAuthoringWorkspace", "resolveAuthoringPackIdentity", "resolveAuthoringRendererIdentity"],
  "zudo-composer/editing": ["createEditingService"],
  "zudo-composer/hosted-content": ["createHostedContentService", "projectHostedSite", "canonicalSerialize"],
  "zudo-composer/hosted-content/preview": ["createHostedPreviewController", "createHostedPreviewHost"],
  "zudo-composer/site-build": ["compileStaticSite", "compileAuthoringWorkspaceSnapshot"],
  "@zudo-composer/component-contract": ["defineComponentPack", "defineComponent"],
};

const temporary = await mkdtemp(path.join(tmpdir(), "pinsel-external-install-"));
const host = path.join(temporary, "host");
/** @param {string[]} args */
const pnpm = (args) => execFile("corepack", ["pnpm", ...args], { cwd: host, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
try {
  await execFile("mkdir", ["-p", host]);
  await writeFile(path.join(host, "package.json"), `${JSON.stringify({
    name: "pinsel-external-install", private: true, version: "0.0.0", type: "module", packageManager: root.packageManager, engines: root.engines,
    dependencies: { "zudo-composer": toolSpec, "@zudo-composer/component-contract": contractSpec, "@takazudo/zfb": zfb },
  }, null, 2)}\n`);
  await writeFile(path.join(host, "pnpm-workspace.yaml"), "packages: []\nautoInstallPeers: false\nstrictPeerDependencies: true\nallowBuilds:\n  '@zudo-composer/component-contract': true\n  esbuild: true\n");
  await pnpm(["install", "--lockfile-only"]);
  const lock = await readFile(path.join(host, "pnpm-lock.yaml"), "utf8");
  for (const spec of [toolSpec, contractSpec]) assert.ok(lock.includes(spec.slice(spec.indexOf("#") + 1)), `lockfile must record ${spec}`);
  for (const protocol of ["file:", "link:", "workspace:", "path:"]) assert.ok(!lock.includes(` ${protocol}`) && !lock.includes(`\n${protocol}`), `lockfile must not use ${protocol}`);
  await pnpm(["install", "--frozen-lockfile"]);
  assert.equal(await readFile(path.join(host, "pnpm-lock.yaml"), "utf8"), lock, "frozen reinstall must not rewrite the lockfile");
  await writeFile(path.join(host, "probe.mjs"), `const names = {};\nfor (const subpath of ${JSON.stringify(Object.keys(exportsUsed))}) names[subpath] = Object.keys(await import(subpath)).sort();\nconsole.log(JSON.stringify(names));\n`);
  const probe = await execFile(process.execPath, ["probe.mjs"], { cwd: host, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  /** @type {Record<string, string[]>} */
  const names = JSON.parse(probe.stdout);
  for (const [subpath, expected] of Object.entries(exportsUsed)) {
    for (const name of expected) assert.ok(names[subpath]?.includes(name), `${subpath} must export ${name}`);
  }
  const installed = JSON.parse(await readFile(path.join(host, "node_modules/zudo-composer/package.json"), "utf8"));
  assert.equal(installed.peerDependencies["@takazudo/zfb"], zfb, "Installed Composer must declare the host's renderer version");
  console.log(JSON.stringify({ host, zfb, nodeVersion: process.versions.node, toolSpec, contractSpec, installedVersion: installed.version, subpaths: Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.length])) }, null, 2));
  console.log("external-install: fresh lockfile, frozen reinstall and every public subpath import passed outside the repository.");
} finally {
  await rm(temporary, { recursive: true, force: true });
}
