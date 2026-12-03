import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const directoryName = "player-runtime";
const prefix = `${directoryName}/`;
const assetPath =
  /^assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|svg|png|webp|woff2?|wasm)$/;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function playerRuntimeAssetPath(path) {
  if (!path.startsWith(prefix)) return false;
  const file = path.slice(prefix.length);
  return file === "index.html" || file === "runtime.json" || assetPath.test(file);
}

export function auditPlayerRuntime(directory, siteFiles) {
  const files = siteFiles.filter((path) => path.startsWith(prefix));
  if (!files.length) return;
  for (const file of files)
    if (!playerRuntimeAssetPath(file))
      throw new Error(`Unexpected file in Studio Player runtime: ${file}`);
  const descriptor = "player-runtime/runtime.json";
  const index = "player-runtime/index.html";
  if (!files.includes(descriptor) || !files.includes(index))
    throw new Error("Studio Player runtime is missing its descriptor or entry.");
  const runtime = JSON.parse(readFileSync(resolve(directory, descriptor), "utf8"));
  const inventory = files.filter((path) => path !== descriptor).sort();
  if (
    runtime?.format !== "visual-nerve-player-runtime" ||
    runtime.formatVersion !== 1 ||
    !Array.isArray(runtime.files) ||
    runtime.files.length !== inventory.length ||
    inventory.length > 512
  )
    throw new Error("Invalid Studio Player runtime descriptor.");
  const verified = inventory.map((file, index) => {
    const bytes = readFileSync(resolve(directory, file));
    const expected = {
      path: file.slice(prefix.length),
      bytes: bytes.byteLength,
      sha256: sha256(bytes),
    };
    const descriptorFile = runtime.files[index];
    if (
      descriptorFile?.path !== expected.path ||
      descriptorFile.bytes !== expected.bytes ||
      descriptorFile.sha256 !== expected.sha256
    )
      throw new Error(`Studio Player runtime digest mismatch: ${file}`);
    return expected;
  });
  if (runtime.id !== sha256(JSON.stringify(verified)))
    throw new Error("Studio Player runtime ID doesn't match its inventory.");

  const html = readFileSync(resolve(directory, index), "utf8");
  if (
    !html.includes('id="visual-nerve-player"') ||
    !html.includes('http-equiv="Content-Security-Policy"') ||
    !html.includes("default-src 'none'; script-src 'self'; worker-src 'self' blob:") ||
    !html.includes("connect-src 'self';") ||
    /<(?:base|iframe|object)\b|<[a-z][^>]*\son[a-z]+\s*=/i.test(html)
  )
    throw new Error("Studio Player entry must use its isolated runtime shell and policy.");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (scripts.length !== 1 || !/\btype="module"/.test(scripts[0][1]))
    throw new Error("Studio Player requires one standalone module entry.");
  for (const script of scripts) {
    const path = script[1].match(/\bsrc="\.\/([^"]+)"/)?.[1];
    if (!path || script[2].trim() || !inventory.includes(prefix + path))
      throw new Error("Studio Player entry scripts must be relative audited assets.");
  }
  for (const [, path] of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi))
    if (!path.startsWith("./") || !inventory.includes(prefix + path.slice(2)))
      throw new Error("Studio Player stylesheets must be relative audited assets.");
}
