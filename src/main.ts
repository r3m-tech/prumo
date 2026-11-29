import path from "node:path";
import * as core from "@actions/core";
import { audit, type Options } from "./audit.js";

/** GitHub Action entry point. */
async function run(): Promise<void> {
  const dir = core.getInput("path") || "docs";
  const site = core.getInput("site") || undefined;
  const creator = core.getInput("creator") || undefined;
  const host = core.getInput("host") || "auto";
  if (!["auto", "cloudflare-pages", "github-pages"].includes(host)) {
    throw new Error(`host must be auto, cloudflare-pages or github-pages (got "${host}")`);
  }
  const htmlValidate = core.getBooleanInput("html-validate");
  const failOnWarning = core.getBooleanInput("fail-on-warning");
  const ignoreUnused = core.getMultilineInput("ignore-unused");

  const report = await audit({ dir, site, creator, htmlValidate, ignoreUnused, host: host as Options["host"] });
  core.info(report.format());

  for (const r of report.results) {
    if (r.level !== "FAIL" && r.level !== "WARN") continue;
    const props: core.AnnotationProperties = { title: "prumo" };
    if (r.file) props.file = path.join(dir, r.file);
    if (r.line) props.startLine = r.line;
    (r.level === "FAIL" ? core.error : core.warning)(r.message, props);
  }

  const fails = report.count("FAIL");
  const warns = report.count("WARN");
  core.setOutput("failures", fails);
  core.setOutput("warnings", warns);

  const rows = report.results
    .filter((r) => r.level !== "PASS")
    .map((r) => [r.level, r.message, r.file ? `${r.file}${r.line ? `:${r.line}` : ""}` : ""]);
  core.summary
    .addHeading("Prumo", 2)
    .addRaw(`${fails} FAIL, ${warns} WARN, ${report.count("PASS")} PASS, ${report.count("INFO")} INFO`, true);
  if (rows.length) {
    core.summary.addTable([[{ data: "Level", header: true }, { data: "Problem", header: true }, { data: "File", header: true }], ...rows]);
  }
  await core.summary.write();

  if (fails) core.setFailed(`${fails} check(s) failed`);
  else if (warns && failOnWarning) core.setFailed(`${warns} warning(s) and fail-on-warning is on`);
}

run().catch((e: unknown) => core.setFailed(e instanceof Error ? e.message : String(e)));
