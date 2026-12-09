#!/usr/bin/env node
import { parseArgs } from "node:util";
import { audit } from "./audit.js";
import { live } from "./live.js";
import type { Report } from "./report.js";

const USAGE = `Usage: prumo [DIR] [--host auto|cloudflare-pages|github-pages] [--site URL] [--creator ID] [--ignore-unused GLOB]... [--no-html-validate] [--fail-on-warning]
       prumo live URL [--fail-on-warning]

Checks a static site folder (default: docs) against the static-site standard.
With live, checks the published site at URL instead: the headers the host sends, redirects to
the canonical host, robots.txt, sitemap.xml, llms.txt, security.txt and the 404 status.
Exit code 1 when any check fails.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    site: { type: "string" },
    host: { type: "string", default: "auto" },
    creator: { type: "string" },
    "ignore-unused": { type: "string", multiple: true },
    "no-html-validate": { type: "boolean" },
    "fail-on-warning": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

let report: Report;
if (positionals[0] === "live") {
  if (!positionals[1]) {
    console.error(USAGE);
    process.exit(2);
  }
  report = await live({ url: positionals[1] });
} else report = await audit({
  dir: positionals[0] ?? "docs",
  site: values.site,
  host: values.host as "auto" | "cloudflare-pages" | "github-pages",
  creator: values.creator,
  htmlValidate: !values["no-html-validate"],
  ignoreUnused: values["ignore-unused"],
});
console.log(report.format());
const failed = report.count("FAIL") > 0 || (values["fail-on-warning"] === true && report.count("WARN") > 0);
process.exit(failed ? 1 : 0);
