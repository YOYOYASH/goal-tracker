import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const outDir = mkdtempSync(join(tmpdir(), "spark-fe-test-"));
const testEntries = ["src/lib/time.test.ts", "src/lib/api.test.ts"];

try {
  await build({
    entryPoints: testEntries,
    outdir: outDir,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });

  const outFiles = testEntries.map((entry) =>
    join(outDir, entry.split("/").pop().replace(/\.ts$/, ".mjs"))
  );
  const res = spawnSync(process.execPath, ["--test", ...outFiles], { stdio: "inherit" });
  process.exitCode = res.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
