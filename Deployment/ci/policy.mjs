import { readFileSync, writeFileSync } from "node:fs";

const [work, reports] = process.argv.slice(2);
const findings = [];
const missing = [];
for (const [scan, expected] of Object.entries({
    source: ["pnpm", "packages-props"],
    config: ["dockerfile", "kubernetes"],
    image: ["dotnet-core", "dockerfile"],
})) {
    const { Results: results } = JSON.parse(readFileSync(work + "/" + scan + ".json", "utf8"));
    for (const type of expected) {
        if (!results.some(result => result.Type === type)) missing.push(scan + "/" + type);
    }
    if (scan === "image" && !results.some(r => r.Class === "os-pkgs" && r.Packages?.length)) missing.push("image/os");
    for (const result of results) {
        for (const category of ["Vulnerabilities", "Misconfigurations", "Secrets"]) {
            for (const item of result[category] ?? []) {
                findings.push({
                    scan, category, target: result.Target, severity: item.Severity,
                    id: item.VulnerabilityID ?? item.ID ?? item.RuleID, package: item.PkgName,
                    version: item.InstalledVersion, fix: item.FixedVersion,
                    blocking: category === "Secrets" || ["HIGH", "CRITICAL"].includes(item.Severity),
                });
            }
        }
    }
}
const blocked = findings.filter(f => f.blocking);
const summary = { revision: process.env.GITHUB_SHA, missing, blocked: blocked.length, findings };
writeFileSync(reports + "/review.json", JSON.stringify(summary, null, 2));
console.log("Trivy findings:", findings.length, "blocking:", blocked.length, "missing scans:", missing);
for (const issue of blocked) console.error(JSON.stringify(issue));
if (missing.length || blocked.length) process.exitCode = 1;
