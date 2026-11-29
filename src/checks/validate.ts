import { FileSystemConfigLoader, HtmlValidate } from "html-validate";
import type { Report } from "../report.js";
import type { Site } from "../site.js";

/**
 * Runs html-validate on every page. A .htmlvalidate.json in the site folder or any
 * parent (the repo root) takes precedence; without one, html-validate:standard applies (no stylistic rules).
 */
export async function checkHtml(site: Site, report: Report): Promise<void> {
  const loader = new FileSystemConfigLoader({ extends: ["html-validate:standard"] });
  const validator = new HtmlValidate(loader);
  let problems = 0;
  for (const file of site.pages.keys()) {
    const result = await validator.validateFile(site.abs(file));
    for (const r of result.results) {
      for (const m of r.messages) {
        problems++;
        report.add(m.severity === 2 ? "FAIL" : "WARN", `${m.message} [html-validate ${m.ruleId}]`, file, m.line);
      }
    }
  }
  if (!problems) report.pass(`html-validate: ${site.pages.size} pages valid`);
}
