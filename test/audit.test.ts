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

  it("reports html-validate warnings as WARN", async () => {
    const dir = site((e) => e.replace("index.html", '<button type="button"', "<button"));
    writeFileSync(path.join(dir, "..", ".htmlvalidate.json"), JSON.stringify({ extends: ["html-validate:standard"], rules: { "no-implicit-button-type": "warn" } }));
    const results = await run(dir);
    expect(fails(results)).toEqual([]);
    expect(warns(results).map((r) => r.message)).toEqual([expect.stringMatching(/missing recommended "type" attribute \[html-validate no-implicit-button-type\]/)]);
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

/** Messages of `level` for the site in `dir`. */
async function messages(dir: string, level: Result["level"], options: Partial<Options> = {}): Promise<string[]> {
  return (await run(dir, { htmlValidate: false, ...options })).filter((r) => r.level === level).map((r) => r.message);
}

/** At least one result of `level` matches `message` (other results may come with it). */
async function expectMessage(dir: string, level: Result["level"], message: RegExp, options: Partial<Options> = {}) {
  expect(await messages(dir, level, options)).toContainEqual(expect.stringMatching(message));
}

describe("audit setup", () => {
  it("stops when the folder has no index.html", async () => {
    const results = await run(site((e) => e.remove("index.html")));
    expect(results).toEqual([expect.objectContaining({ level: "FAIL", message: expect.stringMatching(/index\.html not found/) })]);
  });

  it("warns when it can't tell the site URL", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<link rel="canonical"[^>]*>/, ""));
    await expectMessage(dir, "WARN", /no site URL/);
    await expectMessage(dir, "FAIL", /no <link rel=canonical>/);
  });

  it("takes the site URL from the options", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<link rel="canonical"[^>]*>/, ""));
    expect(await messages(dir, "WARN", { site: "https://www.example.com/" })).not.toContainEqual(expect.stringMatching(/no site URL/));
  });
});

describe("home page: head", () => {
  it("rejects an inline data:image", async () => {
    const dir = site((e) => e.replace("index.html", "</main>", '<img src="data:image/png;base64,iVBORw0KGgo=" alt="dot" width="1" height="1"></main>'));
    await expectMessage(dir, "FAIL", /base64 data:image/);
  });

  it("expects the canonical on https://www.", async () => {
    const dir = site((e) => e.replace("index.html", 'rel="canonical" href="https://www.example.com/"', 'rel="canonical" href="https://example.com/"'));
    await expectMessage(dir, "WARN", /canonical https:\/\/example\.com\/ \(expected https:\/\/www\.…\/\)/);
  });

  it("checks the title and description length and meta robots", async () => {
    const dir = site((e) => e
      .replace("index.html", "<title>Example Studio - Web Design in Lisbon</title>", `<title>${"Example Studio web design ".repeat(4)}</title>`)
      .replace("index.html", /<meta name="description" content="[^"]*">/, '<meta name="description" content="Too short.">')
      .replace("index.html", 'content="index,follow"', 'content="noindex"'));
    const w = await messages(dir, "WARN");
    expect(w).toContainEqual(expect.stringMatching(/<title> \d+ chars \(max 65\)/));
    expect(w).toContainEqual(expect.stringMatching(/meta description 10 chars/));
    expect(w).toContainEqual(expect.stringMatching(/meta robots 'noindex'/));
  });

  it("requires og:image as an absolute https URL", async () => {
    const dir = site((e) => e.replace("index.html", 'property="og:image" content="https://www.example.com/assets/images/og-image.jpg"', 'property="og:image" content="/assets/images/og-image.jpg"'));
    await expectMessage(dir, "FAIL", /og:image must be an absolute https URL/);
  });

  it("warns when og:url differs from the canonical", async () => {
    const dir = site((e) => e.replace("index.html", 'property="og:url" content="https://www.example.com/"', 'property="og:url" content="https://www.example.com/en/"'));
    await expectMessage(dir, "WARN", /og:url https:\/\/www\.example\.com\/en\/ differs from the canonical/);
  });

  it("checks og-image.jpg dimensions, also when it isn't an image", async () => {
    await expectMessage(site((e) => e.copy("assets/images/logo.png", "assets/images/og-image.jpg")), "FAIL", /og-image\.jpg 400×200/);
    await expectMessage(site((e) => e.write("assets/images/og-image.jpg", "not an image")), "FAIL", /og-image\.jpg \? 0 KB/);
  });

  it("requires the icon, apple-touch-icon and manifest links", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<link rel="apple-touch-icon"[^>]*>/, ""));
    await expectMessage(dir, "FAIL", /no <link rel=apple-touch-icon>/);
  });

  it("requires the page styles under assets/css/", async () => {
    const dir = site((e) => e.write("site.css", "body{}").replace("index.html", 'href="assets/css/site.css"', 'href="site.css"'));
    await expectMessage(dir, "FAIL", /page styles in assets\/css\/ — linked: site\.css/);
  });

  it("collects external scripts for the CSP check", async () => {
    const dir = site((e) => e.replace("index.html", "</head>", '<script defer src="https://cdn.example.net/widget.js"></script></head>'));
    await expectMessage(dir, "FAIL", /cdn\.example\.net used by index\.html but not in the CSP/);
  });

  it("warns on blocking scripts, and only notes a tiny one", async () => {
    const tiny = site((e) => e.write("assets/js/early.js", "document.documentElement.className='js';").replace("index.html", "</head>", '<script src="assets/js/early.js"></script></head>'));
    await expectMessage(tiny, "INFO", /tiny blocking script\(s\) before first paint/);
    const big = site((e) => e.write("assets/js/app.js", "// app\n".repeat(200)).replace("index.html", "</head>", '<script src="assets/js/app.js"></script></head>'));
    await expectMessage(big, "WARN", /scripts load with defer\/async — blocking: assets\/js\/app\.js/);
  });

  it("requires analytics.js", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<script defer src="assets\/js\/analytics\.js"><\/script>/, ""));
    await expectMessage(dir, "FAIL", /assets\/js\/analytics\.js not referenced/);
  });
});

describe("home page: images, headings and links", () => {
  it("notes images without width/height and without fetchpriority", async () => {
    const dir = site((e) => e.replace("index.html", ' width="400" height="200" fetchpriority="high"', ""));
    const info = await messages(dir, "INFO");
    expect(info).toContainEqual(expect.stringMatching(/1 <img> without width\/height/));
    expect(info).toContainEqual(expect.stringMatching(/no image with fetchpriority="high"/));
  });

  it("warns when the first image is lazy", async () => {
    const dir = site((e) => e.replace("index.html", 'fetchpriority="high"', 'loading="lazy"'));
    await expectMessage(dir, "WARN", /first image assets\/images\/logo\.png is lazy/);
  });

  it("warns on a large image without srcset", async () => {
    const dir = site((e) => e
      .write("assets/images/photo.png", Buffer.alloc(130_000))
      .replace("index.html", "</main>", '<img src="assets/images/photo.png" alt="Studio" width="800" height="600"></main>'));
    await expectMessage(dir, "WARN", /assets\/images\/photo\.png is 127 KB without srcset/);
  });

  it("needs exactly one h1 that shares a word with the title", async () => {
    await expectMessage(site((e) => e.replace("index.html", "<h1>Web design studio in Lisbon</h1>", "")), "FAIL", /0 <h1> on the page/);
    await expectMessage(site((e) => e.replace("index.html", "<h1>Web design studio in Lisbon</h1>", "<h1>Hello there</h1>")), "WARN", /shares no word with <title>/);
  });

  it("warns on skipped and empty heading levels", async () => {
    const dir = site((e) => e.replace("index.html", '<h2 id="faq">How long does a site take?</h2>', '<h3 id="faq">How long does a site take?</h3><h2></h2>'));
    const w = await messages(dir, "WARN");
    expect(w).toContainEqual(expect.stringMatching(/skipped levels: h1→h3/));
    expect(w).toContainEqual(expect.stringMatching(/empty: h2/));
  });

  it("warns when an aria-label doesn't contain the visible text", async () => {
    const dir = site((e) => e.replace("index.html", '<a href="#faq">Questions</a>', '<a href="#faq" aria-label="Go to the FAQ">Questions</a>'));
    await expectMessage(dir, "WARN", /aria-label "Go to the FAQ" doesn't contain the visible text "Questions"/);
  });

  it("judges image links with alt=\"\" by their accessible name", async () => {
    const logo = (attrs: string, text = "") => site((e) => e.replace("index.html", "</main>", `<a href="/"${attrs}><img src="assets/images/logo.png" alt="" width="40" height="20">${text}</a></main>`));
    await expectMessage(logo(""), "FAIL", /link whose only content is an image with alt=""/);
    await expectMessage(logo(' aria-hidden="true" tabindex="-1"'), "WARN", /alt="" on images inside an aria-hidden link/);
    await expectMessage(logo("", " Home"), "INFO", /alt="" on images next to link text/);
  });
});

describe("home page: JSON-LD", () => {
  const graph = (from: string, to: string) => site((e) => e.replace("index.html", from, to));

  it("requires JSON-LD", async () => {
    const dir = site((e) => e.replace("index.html", /\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/, ""));
    await expectMessage(dir, "FAIL", /no JSON-LD/);
  });

  it("warns on nodes without @id, and on a WebSite @id off the canonical", async () => {
    await expectMessage(graph('"@id": "https://www.example.com/#faq",', ""), "WARN", /JSON-LD nodes without @id: FAQPage/);
    await expectMessage(graph('"@id": "https://www.example.com/#website"', '"@id": "https://www.example.com/#site"'), "WARN", /WebSite @id https:\/\/www\.example\.com\/#site \(expected https:\/\/www\.example\.com\/#website\)/);
  });

  it("requires a WebSite node", async () => {
    await expectMessage(graph('"@type": "WebSite"', '"@type": "CreativeWork"'), "FAIL", /no WebSite node/);
  });

  it("ignores sameAs values that aren't URLs", async () => {
    const dir = graph('"url": "https://www.example.com/",\n        "logo"', '"url": "https://www.example.com/",\n        "sameAs": ["not a url", "https://instagram.com/example"],\n        "logo"');
    expect(await messages(dir, "FAIL")).toEqual([]);
  });

  it("checks the offers of the main entity", async () => {
    const catalog = (items: string) => graph('"makesOffer": { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Web design" } }', `"hasOfferCatalog": { "@type": "OfferCatalog", "itemListElement": [${items}] }`);
    await expectMessage(catalog('{ "@type": "Offer", "itemOffered": { "@type": "Product", "name": "Theme" } }'), "WARN", /1 item\(s\) without itemOffered Service/);
    await expectMessage(catalog(""), "INFO", /main entity lists no offers/);
    expect(await messages(catalog('{ "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Web design" } }'), "PASS")).toContainEqual("1 Service offers in JSON-LD");
  });

  it("matches FAQ answers through HTML entities", async () => {
    const dir = site((e) => e
      .replace("index.html", '"text": "Most sites launch in two to four weeks."', '"text": "Most sites launch in two to four weeks. It\'s quick."')
      .replace("index.html", "<strong>two to four weeks</strong>.", "<strong>two to four weeks</strong>. It&#39;s&#x20;quick."));
    expect(await messages(dir, "FAIL")).toEqual([]);
  });
});

describe("config and text files", () => {
  it("warns without a favicon.svg or favicon.png source", async () => {
    const dir = site((e) => e.remove("assets/images/icons/favicon.svg").replace("index.html", /\s*<link rel="icon" type="image\/svg\+xml"[^>]*>/, ""));
    await expectMessage(dir, "WARN", /no assets\/images\/icons\/favicon\.svg/);
  });

  it("warns on relative paths in 404.html", async () => {
    const dir = site((e) => e.replace("404.html", 'href="/assets/css/404.css"', 'href="assets/css/404.css"'));
    await expectMessage(dir, "WARN", /relative path assets\/css\/404\.css in 404\.html/);
  });

  it("checks the security headers", async () => {
    const noCsp = site((e) => e.replace("_headers", /\s*Content-Security-Policy:[^\n]*/, ""));
    await expectMessage(noCsp, "FAIL", /_headers has no Content-Security-Policy/);
    const weak = site((e) => e
      .replace("_headers", "; frame-ancestors 'none'", "")
      .replace("_headers", /\s*X-Frame-Options:[^\n]*/, "")
      .replace("_headers", "geolocation=()", "geolocation=(), interest-cohort=()")
      .replace("_headers", "https://:project.pages.dev/*", "https://example.net/*"));
    const results = await run(weak, { htmlValidate: false });
    const text = results.map((r) => `${r.level} ${r.message}`);
    expect(text).toEqual(expect.arrayContaining([
      expect.stringMatching(/^WARN CSP lacks frame-ancestors 'none'/),
      expect.stringMatching(/^FAIL _headers lacks X-Frame-Options/),
      expect.stringMatching(/^WARN Permissions-Policy has the obsolete interest-cohort/),
      expect.stringMatching(/^FAIL _headers lacks the \*\.pages\.dev noindex rules/),
    ]));
  });

  it("requires the CSP to allow GA4 when analytics.js loads it", async () => {
    const dir = site((e) => e.replace("_headers", " https://www.googletagmanager.com", ""));
    await expectMessage(dir, "FAIL", /CSP in _headers doesn't allow www\.googletagmanager\.com/);
  });

  it("checks the web manifest", async () => {
    const M = "assets/images/icons/manifest.webmanifest";
    await expectMessage(site((e) => e.write(M, "{ not json")), "FAIL", /manifest doesn't parse/);
    await expectMessage(site((e) => e.replace(M, '"short_name": "Example",', "")), "FAIL", /manifest lacks short_name/);
    await expectMessage(site((e) => e.replace(M, ', "form_factor": "wide"', "")), "FAIL", /manifest screenshots \(2, wide: 0/);
  });

  it("follows the icons of manifest shortcuts", async () => {
    const dir = site((e) => e.replace("assets/images/icons/manifest.webmanifest", '"screenshots": [', '"shortcuts": [{ "name": "Contact", "url": "/", "icons": [{ "src": "/assets/images/icons/missing.png", "sizes": "96x96" }] }],\n  "screenshots": ['));
    await expectMessage(dir, "FAIL", /broken reference \/assets\/images\/icons\/missing\.png/);
  });

  it("checks robots.txt and sitemap.xml", async () => {
    await expectMessage(site((e) => e.replace("robots.txt", "Allow: /", "Disallow: /")), "FAIL", /robots\.txt disallows everything/);
    const sitemap = site((e) => e
      .replace("sitemap.xml", "<loc>https://www.example.com/</loc>", "<loc>https://other.example/</loc>")
      .replace("sitemap.xml", /<lastmod>[^<]*<\/lastmod>/g, ""));
    const results = await run(sitemap, { htmlValidate: false });
    const text = results.map((r) => `${r.level} ${r.message}`);
    expect(text).toEqual(expect.arrayContaining([
      expect.stringMatching(/^FAIL URL outside https:\/\/www\.example\.com: https:\/\/other\.example\//),
      expect.stringMatching(/^FAIL sitemap\.xml lacks the canonical URL/),
      expect.stringMatching(/^WARN sitemap lastmod missing/),
    ]));
  });

  it("checks llms.txt", async () => {
    await expectMessage(site((e) => e.replace("llms.txt", "# Example Studio", "Example Studio")), "FAIL", /llms\.txt must start with '# Name'/);
    await expectMessage(site((e) => e.write("llms.txt", "# Example Studio\n\nNo links here.\n")), "FAIL", /llms\.txt has no Markdown links/);
    await expectMessage(site((e) => e.replace("llms.txt", /- \[Maker\][^\n]*\n/, "")), "WARN", /llms\.txt doesn't credit the creator \(maker\.example\)/);
  });

  it("checks analytics.js", async () => {
    const A = "assets/js/analytics.js";
    await expectMessage(site((e) => e.replace(A, "G-TEST", "{{GA4_ID}}")), "FAIL", /analytics\.js still has a placeholder token/);
    await expectMessage(site((e) => e.replace(A, "www.example.com", "example.org")), "WARN", /hostname check doesn't match the canonical host/);
    const noPrivacy = site((e) => e.remove("privacy").replace("index.html", '<a href="privacy/">Privacy</a>', "").replace("sitemap.xml", /\s*<url>\s*<loc>https:\/\/www\.example\.com\/privacy\/<\/loc>[\s\S]*?<\/url>/, ""));
    await expectMessage(noPrivacy, "FAIL", /there is no privacy page/);
  });

  it("checks the security.txt expiry", async () => {
    const expiring = (days: number) => site((e) => {
      const expires = new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
      mkdirSync(path.join(e.dir, ".well-known"), { recursive: true });
      e.write(".well-known/security.txt", `Contact: mailto:security@example.com\nExpires: ${expires}\n`);
    });
    await expectMessage(expiring(-2), "FAIL", /security\.txt expires in -\d+ days/);
    await expectMessage(expiring(30), "WARN", /security\.txt expires in (29|30) days/);
  });
});

describe("references", () => {
  it("ignores URLs that don't parse", async () => {
    const dir = site((e) => e.replace("index.html", '<a href="privacy/">Privacy</a>', '<a href="privacy/">Privacy</a> <a href="https://[bad">Bad</a>'));
    expect(await messages(dir, "FAIL")).not.toContainEqual(expect.stringMatching(/\[bad/));
  });

  it("follows srcset and a folder's index.html", async () => {
    const dir = site((e) => e.replace("index.html", 'src="assets/images/logo.png" alt', 'src="assets/images/logo.png" srcset="assets/images/logo.png 1x, assets/images/missing@2x.png 2x" alt'));
    await expectMessage(dir, "FAIL", /broken reference assets\/images\/missing@2x\.png/);
    const folder = site((e) => e.replace("index.html", 'href="privacy/"', 'href="privacy"'));
    expect(await messages(folder, "FAIL")).toEqual([]);
  });
});

function writeSecurityTxt(dir: string): void {
  const expires = new Date(Date.now() + 300 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  const wk = path.join(dir, ".well-known");
  mkdirSync(wk, { recursive: true });
  writeFileSync(path.join(wk, "security.txt"), `Contact: mailto:security@example.com\nExpires: ${expires}\n`);
}

