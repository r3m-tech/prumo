import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, type Options } from "../src/audit.js";
import type { Result } from "../src/report.js";

const FIXTURE = path.join(import.meta.dirname, "fixtures/good/docs");
const CREATOR = "https://www.maker.example/#org";
const temps: string[] = [];

afterEach(() => {
  for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true });
});

/** A copy of the good fixture in a temp docs/ folder, changed by `edit`. */
function site(edit: (docs: Edit) => void = () => {}): string {
  const tmp = mkdtempSync(path.join(tmpdir(), "ssc-"));
  temps.push(tmp);
  const docs = path.join(tmp, "docs");
  cpSync(FIXTURE, docs, { recursive: true });
  edit(new Edit(docs));
  return docs;
}

class Edit {
  constructor(readonly dir: string) {}
  replace(file: string, from: string | RegExp, to: string): this {
    const p = path.join(this.dir, file);
    const before = readFileSync(p, "utf8");
    const after = before.replace(from, to);
    if (after === before) throw new Error(`no match for ${from} in ${file}`);
    writeFileSync(p, after);
    return this;
  }
  write(file: string, content: string | Buffer): this {
    writeFileSync(path.join(this.dir, file), content);
    return this;
  }
  copy(from: string, to: string): this {
    cpSync(path.join(this.dir, from), path.join(this.dir, to), { recursive: true });
    return this;
  }
  remove(file: string): this {
    rmSync(path.join(this.dir, file), { recursive: true });
    return this;
  }
}

async function run(dir: string, options: Partial<Options> = {}): Promise<Result[]> {
  const report = await audit({ dir, creator: CREATOR, ...options });
  return report.results;
}

const fails = (results: Result[]) => results.filter((r) => r.level === "FAIL");
const warns = (results: Result[]) => results.filter((r) => r.level === "WARN");

/** Exactly one FAIL, matching `message`, optionally at file[:line]. */
async function expectOneFail(dir: string, message: RegExp, file?: string, options: Partial<Options> = {}) {
  const f = fails(await run(dir, options));
  expect(f.map((r) => r.message)).toEqual([expect.stringMatching(message)]);
  if (file) expect(f[0]!.file).toBe(file);
  return f[0]!;
}

describe("good site", () => {
  it("passes with no failures or warnings", async () => {
    const results = await run(site());
    expect(fails(results)).toEqual([]);
    expect(warns(results)).toEqual([]);
  });
});

describe("references", () => {
  it("reports a broken local reference with its line", async () => {
    const dir = site((e) => e.replace("index.html", 'href="assets/css/site.css"', 'href="assets/css/nope.css"'));
    const f = fails(await run(dir));
    expect(f.map((r) => r.message)).toContain("broken reference assets/css/nope.css");
    const broken = f.find((r) => r.message === "broken reference assets/css/nope.css")!;
    expect(broken).toMatchObject({ file: "index.html", line: 35 });
  });

  it("reports a broken absolute URL on the site's own host", async () => {
    const dir = site((e) => e.replace("index.html", /og-image\.jpg"/, 'og.jpg"'));
    await expectOneFail(dir, /broken reference https:\/\/www\.example\.com\/assets\/images\/og\.jpg/, "index.html");
  });

  it("reports a broken url() in CSS", async () => {
    const dir = site((e) => e.replace("assets/css/site.css", "../images/logo.png", "../images/gone.png"));
    await expectOneFail(dir, /broken reference \.\.\/images\/gone\.png/, "assets/css/site.css");
  });

  it("reports a file nothing references, unless ignored", async () => {
    const dir = site((e) => e.copy("assets/images/logo.png", "assets/images/orphan.png"));
    await expectOneFail(dir, /not referenced/, "assets/images/orphan.png");
    expect(fails(await run(dir, { ignoreUnused: ["assets/images/orphan.*"] }))).toEqual([]);
  });

  it("reports a page missing from sitemap.xml", async () => {
    const dir = site((e) => e.copy("privacy", "about"));
    await expectOneFail(dir, /not in sitemap\.xml/, "about/index.html");
  });

  it("reports a sitemap URL with no page", async () => {
    const dir = site((e) => e.replace("sitemap.xml", "/privacy/", "/gone/"));
    const f = fails(await run(dir)).map((r) => r.message);
    expect(f).toContain("broken reference https://www.example.com/gone/");
    expect(f).toContain("page is not in sitemap.xml");
  });

  it.each([
    ["style attribute", "<main>", '<main style="color: red">', /style= attribute on <main>/],
    ["style block", "</head>", "<style>main { color: red; }</style></head>", /<style> block/],
    ["inline script", "</body>", "<script>alert(1);</script></body>", /<script> with code/],
    ["event handler", "<main>", '<main onclick="go()">', /onclick= handler/],
  ])("reports inline code: %s", async (_, from, to, message) => {
    const dir = site((e) => e.replace("index.html", from, to));
    const f = fails(await run(dir, { htmlValidate: false }));
    expect(f.map((r) => r.message)).toEqual([expect.stringMatching(message)]);
  });
});

describe("home page", () => {
  it("requires exactly one h1", async () => {
    const dir = site((e) => e.replace("index.html", "<h2 id=\"faq\">How long does a site take?</h2>", "<h1 id=\"faq\">How long does a site take?</h1>"));
    await expectOneFail(dir, /2 <h1> on the page/);
  });

  it("reports an in-page anchor with no target", async () => {
    const dir = site((e) => e.replace("index.html", 'href="#faq"', 'href="#nowhere"'));
    await expectOneFail(dir, /#nowhere points to no id/);
  });

  it("only notes a missing fetchpriority, since the LCP element may be text", async () => {
    const results = await run(site((e) => e.replace("index.html", ' fetchpriority="high"', "")));
    expect(warns(results)).toEqual([]);
    expect(results).toContainEqual(expect.objectContaining({ level: "INFO", message: expect.stringMatching(/no image with fetchpriority="high" \(fine if the LCP element is text/) }));
  });

  it("reports an image without alt", async () => {
    const dir = site((e) => e.replace("index.html", ' alt="Example Studio"', ""));
    const f = fails(await run(dir, { htmlValidate: false }));
    expect(f.map((r) => r.message)).toEqual([expect.stringMatching(/<img> without alt/)]);
  });

  it("reports missing Open Graph tags", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<meta property="og:image:alt"[^>]*>/, ""));
    await expectOneFail(dir, /missing: og:image:alt/);
  });

  it("rejects self-serving reviews in JSON-LD", async () => {
    const dir = site((e) => e.replace("index.html", '"name": "Example Studio",\n        "url"', '"name": "Example Studio",\n        "aggregateRating": { "@type": "AggregateRating", "ratingValue": 5 },\n        "url"'));
    await expectOneFail(dir, /Review\/aggregateRating/);
  });

  it("checks WebSite.creator when a creator is given", async () => {
    await expectOneFail(site(), /WebSite\.creator/, undefined, { creator: "https://www.other.example/#org" });
    expect(fails(await run(site(), { creator: undefined }))).toEqual([]);
  });

  it("rejects sameAs pointing at the creator", async () => {
    const dir = site((e) => e.replace("index.html", '"url": "https://www.example.com/",\n        "logo"', '"url": "https://www.example.com/",\n        "sameAs": ["https://www.maker.example/"],\n        "logo"'));
    await expectOneFail(dir, /sameAs points to another entity/);
  });

  it("checks that FAQ answers match the visible text", async () => {
    const dir = site((e) => e.replace("index.html", "Most sites launch in two to four weeks.", "Sites launch in a day."));
    await expectOneFail(dir, /FAQPage answers match/);
  });

  it("reports unparseable JSON-LD", async () => {
    const dir = site((e) => e.replace("index.html", '"@context": "https://schema.org",', '"@context": "https://schema.org",,'));
    await expectOneFail(dir, /JSON-LD doesn't parse/);
  });
});

describe("headers, manifest and text files", () => {
  it("rejects unsafe-inline in the CSP", async () => {
    const dir = site((e) => e.replace("_headers", "style-src 'self'", "style-src 'self' 'unsafe-inline'"));
    await expectOneFail(dir, /CSP without unsafe/, "_headers");
  });

  it("rejects HSTS preload", async () => {
    const dir = site((e) => e.replace("_headers", "includeSubDomains", "includeSubDomains; preload"));
    await expectOneFail(dir, /HSTS has preload/);
  });

  it("requires external origins in the CSP", async () => {
    const dir = site((e) => e.replace("index.html", "</head>", '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"></head>'));
    await expectOneFail(dir, /fonts\.googleapis\.com used by index\.html but not in the CSP/);
  });

  it("checks manifest image sizes", async () => {
    const dir = site((e) => e.replace("assets/images/icons/manifest.webmanifest", '"sizes": "192x192"', '"sizes": "256x256"'));
    await expectOneFail(dir, /icon-192\.png is 192x192, the manifest says 256x256/);
  });

  it("requires a consent banner when analytics loads GA4", async () => {
    const dir = site((e) => e.replace("index.html", 'id="consent"', 'id="cookies"'));
    await expectOneFail(dir, /no consent banner/);
  });

  it("requires the files of the standard", async () => {
    const dir = site((e) => e.remove("llms.txt"));
    await expectOneFail(dir, /required files — missing: llms\.txt/);
  });

  it("checks the robots.txt sitemap line", async () => {
    const dir = site((e) => e.replace("robots.txt", /Sitemap: .*\n/, ""));
    await expectOneFail(dir, /robots\.txt lacks 'Sitemap/);
  });

  it("requires noindex on the 404 page", async () => {
    const dir = site((e) => e.replace("404.html", /\s*<meta name="robots" content="noindex">/, ""));
    await expectOneFail(dir, /404\.html has robots noindex/);
  });
});

describe("html-validate", () => {
  it("reports invalid HTML with file and line", async () => {
    const dir = site((e) => e.replace("index.html", "<main>", '<main id="faq">'));
    const f = await expectOneFail(dir, /Duplicate ID "faq"/, "index.html");
    expect(f.line).toBe(78); // the second id="faq", on the <h2>
  });

  it("can be turned off", async () => {
    const dir = site((e) => e.replace("index.html", "<main>", '<main id="faq">'));
    expect(fails(await run(dir, { htmlValidate: false }))).toEqual([]);
  });

  it("follows a .htmlvalidate.json next to the site", async () => {
    const dir = site((e) => e.replace("index.html", '<button type="button"', "<button"));
    expect(fails(await run(dir))).toEqual([]); // not in html-validate:standard
    writeFileSync(path.join(dir, "..", ".htmlvalidate.json"), JSON.stringify({ extends: ["html-validate:recommended"] }));
    expect(fails(await run(dir)).map((r) => r.message)).toEqual([expect.stringMatching(/missing recommended "type" attribute/)]);
  });
});

describe("inline scripts allowed by hash", () => {
  const code = 'document.documentElement.dataset.js="1"';
  const hash = createHash("sha256").update(code).digest("base64");

  it("accepts an inline script whose sha256 is in the CSP", async () => {
    const dir = site((e) => e
      .replace("index.html", "</head>", `<script>${code}</script></head>`)
      .replace("_headers", "script-src 'self'", `script-src 'self' 'sha256-${hash}'`));
    expect(fails(await run(dir))).toEqual([]);
  });

  it("rejects it when the hash doesn't match", async () => {
    const dir = site((e) => e
      .replace("index.html", "</head>", `<script>${code};</script></head>`)
      .replace("_headers", "script-src 'self'", `script-src 'self' 'sha256-${hash}'`));
    await expectOneFail(dir, /inline code \(<script> with code\)/, "index.html");
  });
});

describe("SVG fragments", () => {
  it("checks that an #id used from an SVG sprite exists", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="mail" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></symbol></svg>\n';
    const use = (id: string) => `<p><svg aria-hidden="true" width="24" height="24"><use href="assets/images/icons.svg#${id}"></use></svg></p></main>`;
    const good = site((e) => e.write("assets/images/icons.svg", svg).replace("index.html", "</main>", use("mail")));
    expect(fails(await run(good))).toEqual([]);
    const bad = site((e) => e.write("assets/images/icons.svg", svg).replace("index.html", "</main>", use("phone")));
    await expectOneFail(bad, /no id="phone" in assets\/images\/icons\.svg/, "index.html");
  });
});

describe("host: github-pages", () => {
  /** The good site, served by GitHub Pages: CNAME, .nojekyll and security.txt, no _headers. */
  const ghSite = (edit: (e: Edit) => void = () => {}) => site((e) => {
    e.copy("_headers", "../docs-headers").write("CNAME", "www.example.com\n").write(".nojekyll", "").remove("_headers");
    writeSecurityTxt(e.dir);
    edit(e);
  });

  it("is detected from CNAME and passes without _headers", async () => {
    const results = await run(ghSite());
    expect(results).toContainEqual(expect.objectContaining({ level: "INFO", message: "host: github-pages (detected from CNAME)" }));
    expect(fails(results)).toEqual([]);
    expect(warns(results)).toEqual([]);
  });

  it("warns that _headers is not read, and doesn't check it", async () => {
    const results = await run(ghSite((e) => e.copy("../docs-headers", "_headers")));
    expect(fails(results)).toEqual([]);
    expect(warns(results).map((r) => r.message)).toEqual([expect.stringMatching(/_headers is read only by Cloudflare Pages/)]);
  });

  it("warns on inline code when no CSP applies, and fails under a <meta> CSP", async () => {
    const script = (e: Edit) => e.replace("index.html", "</head>", "<script>document.title = 'x';</script></head>");
    const noCsp = await run(ghSite(script));
    expect(fails(noCsp)).toEqual([]);
    expect(warns(noCsp).map((r) => r.message)).toEqual([expect.stringMatching(/runs only because no CSP applies/)]);
    const meta = ghSite((e) => script(e).replace("index.html", "<meta charset=\"UTF-8\">", "<meta charset=\"UTF-8\">\n  <meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'self'\">"));
    await expectOneFail(meta, /blocked by the CSP/, "index.html");
  });

  it("requires CNAME to match the canonical host", async () => {
    await expectOneFail(ghSite((e) => e.write("CNAME", "example.com\n")), /CNAME example\.com differs from the canonical host www\.example\.com/, "CNAME");
  });

  it("requires .nojekyll when files start with . or _", async () => {
    const f = fails(await run(ghSite((e) => e.remove(".nojekyll").write("CNAME", "www.example.com\n")), { host: "github-pages" }));
    expect(f.map((r) => r.message)).toEqual([
      expect.stringMatching(/required files — missing: \.nojekyll/),
      expect.stringMatching(/without \.nojekyll, GitHub Pages doesn't publish \.well-known\/security\.txt/),
    ]);
  });

  it("warns when security.txt is missing", async () => {
    const w = warns(await run(ghSite((e) => e.remove(".well-known"))));
    expect(w.map((r) => r.message)).toEqual([expect.stringMatching(/no \.well-known\/security\.txt/)]);
  });

  it("on Cloudflare Pages, warns about CNAME and requires _headers", async () => {
    const results = await run(ghSite(), { host: "cloudflare-pages" });
    expect(fails(results).map((r) => r.message)).toEqual([expect.stringMatching(/required files — missing: _headers/)]);
    expect(warns(results).map((r) => r.message)).toEqual(expect.arrayContaining([
      expect.stringMatching(/CNAME is read only by GitHub Pages/),
      expect.stringMatching(/security\.txt in the repo/),
    ]));
  });
});

function writeSecurityTxt(dir: string): void {
  const expires = new Date(Date.now() + 300 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  const wk = path.join(dir, ".well-known");
  mkdirSync(wk, { recursive: true });
  writeFileSync(path.join(wk, "security.txt"), `Contact: mailto:security@example.com\nExpires: ${expires}\n`);
}

