import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const cases = [
    ["low finding", { Misconfigurations: [{ Severity: "LOW" }] }, 0],
    ["unfixed high vulnerability", { Vulnerabilities: [{ Severity: "HIGH" }] }, 1],
    ["critical misconfiguration", { Misconfigurations: [{ Severity: "CRITICAL" }] }, 1],
    ["secret of any severity", { Secrets: [{ Severity: "LOW", Match: "sensitive-example" }] }, 1],
    ["missing OS inventory", { Packages: [] }, 1],
];
for (const [name, finding, expected] of cases) {
    test(name, t => {
        const dir = mkdtempSync(join(tmpdir(), "policy-"));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const save = (scan, Results) => writeFileSync(join(dir, scan + ".json"), JSON.stringify({ Results }));
        save("source", [{ Type: "pnpm" }, { Type: "packages-props" }]);
        save("config", [{ Type: "dockerfile" }, { Type: "kubernetes" }]);
        save("image", [{ Type: "dotnet-core" }, { Type: "dockerfile" }, { Class: "os-pkgs", Packages: [{}], ...finding }]);
        const run = spawnSync(process.execPath, [join(import.meta.dirname, "policy.mjs"), dir, dir], { encoding: "utf8" });
        assert.equal(run.status, expected);
        const report = readFileSync(join(dir, "review.json"), "utf8");
        assert.doesNotMatch(report + run.stdout + run.stderr, /sensitive-example/);
        const { missing, blocked } = JSON.parse(report);
        assert.equal(missing.length + blocked, expected);
    });
}
