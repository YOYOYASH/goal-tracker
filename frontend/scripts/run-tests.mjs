import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const outDir = mkdtempSync(join(tmpdir(), "spark-fe-test-"));
const outFile = join(outDir, "time.test.mjs");

try {
  await build({
    entryPoints: ["src/lib/time.test.ts"],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });

  const res = spawnSync(process.execPath, ["--test", outFile], { stdio: "inherit" });
  process.exitCode = res.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
