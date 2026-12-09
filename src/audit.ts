import { Report } from "./report.js";
import { Site, type Options } from "./site.js";
import { checkReferences } from "./checks/references.js";
import { checkHome } from "./checks/home.js";
import { check404, checkCspOrigins, checkHeaders, checkManifest, checkStructure, checkTextFiles } from "./checks/config.js";
import { checkHtml } from "./checks/validate.js";

export type { Options } from "./site.js";

/** Checks a published site folder against the static-site standard. */
export async function audit(options: Options): Promise<Report> {
  const report = new Report();
  const site = new Site(options);
  if (!site.has("index.html")) {
    report.fail(`${options.dir}/index.html not found`);
    return report;
  }
  if (site.invalidCanonical) report.fail(`canonical "${site.invalidCanonical}" is not an absolute https URL`, "index.html");
  if (!site.origin) report.warn("no site URL: pass `site` or add <link rel=canonical> to index.html");

  checkStructure(site, report);
  checkReferences(site, report);
  checkHome(site, report);
  check404(site, report);
  checkHeaders(site, report);
  checkCspOrigins(site, report);
  checkManifest(site, report);
  checkTextFiles(site, report);
  if (options.htmlValidate !== false) await checkHtml(site, report);
  return report;
}
