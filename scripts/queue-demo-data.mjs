import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const { build } = require("esbuild");
const directory = await mkdtemp(join(tmpdir(), "visualnerve-queue-demo-"));
try {
  const outfile = join(directory, "capture.mjs");
  await build({
    entryPoints: [
      fileURLToPath(
        new URL("../frontend/build/queue-demo-data.ts", import.meta.url),
      ),
    ],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
  });
  const { createQueueDemoData } = await import(pathToFileURL(outfile).href);
  const data = `${JSON.stringify(createQueueDemoData())}\n`;
  const destination = new URL(
    "../hugo/static/site/queue-demo-data.json",
    import.meta.url,
  );
  if (process.argv.includes("--check")) {
    if ((await readFile(destination, "utf8")) !== data) {
      throw new Error(
        "Queue demo samples are stale. Run node scripts/queue-demo-data.mjs.",
      );
    }
  } else await writeFile(destination, data);
} finally {
  await rm(directory, { recursive: true, force: true });
}
