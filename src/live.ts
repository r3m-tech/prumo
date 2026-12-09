import { Report } from "./report.js";
import { parseUrl } from "./url.js";

/** The parts of the Fetch API the live checks use (tests pass a fake). */
export type Fetch = (url: string, init: { redirect: "manual"; signal: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface LiveOptions {
  /** The production home page, e.g. https://www.example.com/. */
  url: string;
  /** Defaults to the global fetch. */
  fetch?: Fetch;
  /** Defaults to the current time (security.txt's Expires is compared with it). */
  now?: Date;
}

interface Response {
  status: number;
  headers: { get(name: string): string | null };
  body: string;
}

const TIMEOUT_MS = 20_000;
const SECURITY_HEADERS = [
  "Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options",
  "X-Frame-Options", "Referrer-Policy", "Permissions-Policy",
];
const FILES = ["robots.txt", "sitemap.xml", "llms.txt"];

/**
 * Checks the published site: what only shows after the deploy (headers the host really sends,
 * redirects to the canonical host, files served, security.txt, the status of an unknown address).
 * Complements the file checks, which never touch the network.
 */
export async function live(options: LiveOptions): Promise<Report> {
  const report = new Report();
  const fetcher: Fetch = options.fetch ?? (globalThis.fetch as unknown as Fetch);
  const now = options.now ?? new Date();
  const get = async (url: string): Promise<Response | undefined> => {
    try {
      const r = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      return { status: r.status, headers: r.headers, body: await r.text() };
    } catch (e) {
      report.fail(`no response from ${url}: ${(e as Error).message}`);
      return undefined;
    }
  };

  const start = parseUrl(options.url);
  if (!start || start.protocol !== "https:") {
    report.fail(`not an absolute https URL: ${options.url}`);
    return report;
  }
  let home = new URL("/", start).href;

  let page = await get(home);
  if (!page) return report;
  const location = redirectTarget(page, home);
  if (location) {
    report.warn(`${home} redirects to ${location}: check the URL with the canonical host`);
    home = new URL("/", location).href;
    page = await get(home);
    if (!page) return report;
  }
  if (page.status !== 200) {
    report.fail(`${home} answers ${page.status}`);
    return report;
  }
  report.pass(`${home} answers 200`);

  const server = page.headers.get("server") ?? "";
  const onCloudflare = /cloudflare/i.test(server);
  report.info(`server: ${server || "not sent"}`);
  checkHeaders(report, page, onCloudflare);

  const robots = page.headers.get("x-robots-tag") ?? "";
  if (/noindex|none/i.test(robots)) report.fail(`the home page sends X-Robots-Tag: ${robots} (noindex leaking to production)`);

  await checkRedirects(report, get, home);
  for (const file of FILES) {
    const r = await get(home + file);
    if (r) report.check(r.status === 200, `${file} answers ${r.status}`);
  }
  await checkSecurityTxt(report, get, home, now);

  const missing = await get(home + "prumo-this-page-does-not-exist");
  if (missing) report.check(missing.status === 404, `an unknown address answers ${missing.status} (expected 404)`, "WARN");
  return report;
}

/** The absolute Location of a redirect, or undefined when `r` isn't one. */
function redirectTarget(r: Response, from: string): string | undefined {
  const location = r.headers.get("location");
  if (r.status < 300 || r.status > 399 || !location) return undefined;
  return parseUrl(location) ? location : new URL(location, from).href;
}

/** Security headers: required where the host sends custom headers (Cloudflare Pages). */
function checkHeaders(report: Report, page: Response, onCloudflare: boolean): void {
  if (!onCloudflare) {
    report.info("not served by Cloudflare: custom headers depend on the host (GitHub Pages sends none; a <meta> CSP is the option there)");
    return;
  }
  const missing = SECURITY_HEADERS.filter((h) => !page.headers.get(h));
  report.check(!missing.length, "security headers" + (missing.length ? ` — missing: ${missing.join(", ")}` : ""));
  if (/preload/i.test(page.headers.get("strict-transport-security") ?? "")) report.fail("HSTS has preload (the standard uses no preload)");
}

/** The other ways to reach the site (no www, http) answer a permanent redirect to the same path on the home's origin. */
async function checkRedirects(report: Report, get: (url: string) => Promise<Response | undefined>, home: string): Promise<void> {
  const host = new URL(home).host;
  const sources = [`http://${host}/`];
  if (host.startsWith("www.")) {
    const apex = host.slice(4);
    sources.unshift(`https://${apex}/`, `http://${apex}/`, `https://${apex}/llms.txt?prumo=1`);
  }
  for (const source of sources) {
    const r = await get(source);
    if (!r) continue;
    const expected = home + (source.includes("llms.txt") ? "llms.txt?prumo=1" : "");
    const target = redirectTarget(r, source);
    const good = (r.status === 301 || r.status === 308) && target === expected;
    report.check(good, `${source} → ${r.status} ${target ?? ""}`.trimEnd() + (good ? "" : ` (expected 301 to ${expected})`), "WARN");
  }
}

/** /.well-known/security.txt is served with Contact and an Expires date ahead. */
async function checkSecurityTxt(report: Report, get: (url: string) => Promise<Response | undefined>, home: string, now: Date): Promise<void> {
  const r = await get(home + ".well-known/security.txt");
  if (!r) return;
  const expires = /^Expires:\s*(\S+)/im.exec(r.body)?.[1];
  if (r.status !== 200 || !/^Contact:/im.test(r.body) || !expires) {
    report.fail(`/.well-known/security.txt answers ${r.status} without Contact and Expires (RFC 9116)`);
    return;
  }
  const days = Math.floor((Date.parse(expires) - now.getTime()) / 86_400_000);
  if (Number.isNaN(days)) report.fail(`security.txt Expires is not a date: ${expires}`);
  else report.add(days < 0 ? "FAIL" : days < 60 ? "WARN" : "PASS", `security.txt expires in ${days} days`);
}
