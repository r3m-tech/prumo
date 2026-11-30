import path from "node:path";
import * as actions from "./actions.js";
import { audit, type Options } from "./audit.js";

/** GitHub Action entry point. */
async function run(): Promise<void> {
  const dir = actions.getInput("path") || "docs";
  const site = actions.getInput("site") || undefined;
  const creator = actions.getInput("creator") || undefined;
  const host = actions.getInput("host") || "auto";
  if (!["auto", "cloudflare-pages", "github-pages"].includes(host)) {
    throw new Error(`host must be auto, cloudflare-pages or github-pages (got "${host}")`);
  }
  const htmlValidate = actions.getBooleanInput("html-validate");
  const failOnWarning = actions.getBooleanInput("fail-on-warning");
  const ignoreUnused = actions.getMultilineInput("ignore-unused");

  const report = await audit({ dir, site, creator, htmlValidate, ignoreUnused, host: host as Options["host"] });
  actions.info(report.format());

  for (const r of report.results) {
    if (r.level !== "FAIL" && r.level !== "WARN") continue;
    const annotation: actions.Annotation = { title: "prumo" };
    if (r.file) annotation.file = path.join(dir, r.file);
    if (r.line) annotation.startLine = r.line;
    (r.level === "FAIL" ? actions.error : actions.warning)(r.message, annotation);
  }

  const fails = report.count("FAIL");
  const warns = report.count("WARN");
  actions.setOutput("failures", fails);
  actions.setOutput("warnings", warns);

  const rows = report.results
    .filter((r) => r.level !== "PASS")
    .map((r) => `| ${r.level} | ${actions.cell(r.message)} | ${r.file ? actions.cell(`${r.file}${r.line ? `:${r.line}` : ""}`) : ""} |`);
  const summary = ["## Prumo", "", `${fails} FAIL, ${warns} WARN, ${report.count("PASS")} PASS, ${report.count("INFO")} INFO`];
  if (rows.length) summary.push("", "| Level | Problem | File |", "| --- | --- | --- |", ...rows);
  actions.writeSummary(summary.join("\n"));

  if (fails) actions.setFailed(`${fails} check(s) failed`);
  else if (warns && failOnWarning) actions.setFailed(`${warns} warning(s) and fail-on-warning is on`);
}

run().catch((e: unknown) => actions.setFailed(e instanceof Error ? e.message : String(e)));
