import { copyFileSync, existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function createVerificacionWorkerCliFixture() {
  const directory = mkdtempSync(path.join(tmpdir(), "minsa-worker-autonomo-"));
  const workerPath = path.join(directory, "verificacion-worker.mjs");
  const loaderPath = path.join(directory, "fake-fetch.mjs");
  copyFileSync(path.join(process.cwd(), "scripts/verificacion-worker.mjs"), workerPath);
  return {
    workerPath,
    execute: ({ env, loaderSource }: { env: Record<string, string | undefined>; loaderSource: string }) => {
      writeFileSync(loaderPath, loaderSource, "utf8");
      return spawnSync(process.execPath, ["--import", pathToFileURL(loaderPath).href, workerPath, "--once"], {
        encoding: "utf8",
        env: { NODE_OPTIONS: process.env.NODE_OPTIONS, SystemRoot: process.env.SystemRoot, ...env, NODE_ENV: "test" },
      });
    },
    dispose: () => {
      for (const file of [loaderPath, workerPath]) if (existsSync(file)) unlinkSync(file);
      rmdirSync(directory);
    },
  };
}
