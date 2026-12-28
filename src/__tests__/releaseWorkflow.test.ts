import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

// The Release build workflow signs with a CLI it installs itself and stops when its version is not
// the lock file's. That shows only on the day of a release: this shows it on the pull request.
describe("release workflow", () => {
  it("installs the signer in the version of package-lock.json", () => {
    const lock = JSON.parse(read("package-lock.json"));
    const cli = lock.packages["node_modules/@tauri-apps/cli"].version;
    const signer = /^\s*TAURI_CLI_VERSION:\s*(\S+)\s*$/m.exec(read(".github/workflows/release.yml"))?.[1];
    expect(signer, "update TAURI_CLI_VERSION in .github/workflows/release.yml").toBe(cli);
  });
});
