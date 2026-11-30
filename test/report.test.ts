import { describe, expect, it } from "vitest";
import { Report } from "../src/report.js";

describe("Report", () => {
  it("keeps each result on one line, so site text can't start a workflow command", () => {
    const report = new Report();
    report.fail("broken reference x\n::error file=index.html::fake\r::add-mask::y", "a.css\n::warning::z", 3);
    const lines = report.format().split("\n");
    expect(lines[0]).toBe("FAIL  broken reference x ::error file=index.html::fake ::add-mask::y (a.css ::warning::z:3)");
    expect(lines.filter((l) => l.startsWith("::"))).toEqual([]);
  });

  it("formats each result with its file and line, then the totals", () => {
    const report = new Report();
    report.fail("broken reference x.png", "index.html", 12);
    report.warn("no lastmod", "sitemap.xml");
    report.info("host: github-pages");
    report.pass("JSON-LD types: WebSite");
    expect(report.format()).toBe(
      [
        "FAIL  broken reference x.png (index.html:12)",
        "WARN  no lastmod (sitemap.xml)",
        "INFO  host: github-pages",
        "PASS  JSON-LD types: WebSite",
        "",
        "1 FAIL, 1 WARN, 1 PASS, 1 INFO",
      ].join("\n"),
    );
  });

  it("leaves the INFO count out when there is none", () => {
    const report = new Report();
    report.check(true, "canonical https://www.example.com/");
    expect(report.format()).toBe("PASS  canonical https://www.example.com/\n\n0 FAIL, 0 WARN, 1 PASS");
  });

  it("points a failed check at its file, and a passed one at none", () => {
    const report = new Report();
    report.check(false, "og-image.jpg 400×200", "FAIL", "assets/images/og-image.jpg");
    report.check(true, "robots ok", "WARN", "robots.txt");
    expect(report.results).toEqual([
      { level: "FAIL", message: "og-image.jpg 400×200", file: "assets/images/og-image.jpg" },
      { level: "PASS", message: "robots ok" },
    ]);
  });
});
