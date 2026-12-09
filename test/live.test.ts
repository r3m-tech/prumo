import { afterEach, describe, expect, it, vi } from "vitest";
import { live, type Fetch } from "../src/live.js";
import type { Result } from "../src/report.js";

const HOME = "https://www.example.com/";
const NOW = new Date("2026-12-09T00:00:00Z");
const HEADERS: Record<string, string> = {
  server: "cloudflare",
  "content-security-policy": "default-src 'self'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=()",
};

interface Fake {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

/** A site that passes every live check; `changes` replaces (or, with an Error, breaks) some URLs. */
function good(changes: Record<string, Fake | Error> = {}): Record<string, Fake | Error> {
  const redirect = (to: string): Fake => ({ status: 301, headers: { location: to } });
  return {
    [HOME]: { status: 200, headers: HEADERS },
    "https://example.com/": redirect(HOME),
    "http://example.com/": redirect(HOME),
    "https://example.com/llms.txt?prumo=1": redirect(HOME + "llms.txt?prumo=1"),
    "http://www.example.com/": redirect(HOME),
    [HOME + "robots.txt"]: { status: 200 },
    [HOME + "sitemap.xml"]: { status: 200 },
    [HOME + "llms.txt"]: { status: 200 },
    [HOME + ".well-known/security.txt"]: { status: 200, body: "Contact: mailto:a@example.com\nExpires: 2099-12-01T00:00:00Z\n" },
    ...changes,
  };
}

/** A fetch that answers from `site`; any other URL is a 404. */
function fake(site: Record<string, Fake | Error>): Fetch {
  return async (url) => {
    const r = site[url] ?? { status: 404 };
    if (r instanceof Error) throw r;
    const headers = new Map(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    return { status: r.status, headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null }, text: async () => r.body ?? "" };
  };
}

async function run(site: Record<string, Fake | Error>, url = HOME): Promise<Result[]> {
  return (await live({ url, fetch: fake(site), now: NOW })).results;
}

const at = (results: Result[], level: Result["level"]) => results.filter((r) => r.level === level).map((r) => r.message);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("live", () => {
  it("passes a site that answers as the standard says", async () => {
    const results = await run(good());
    expect(at(results, "FAIL")).toEqual([]);
    expect(at(results, "WARN")).toEqual([]);
    expect(at(results, "INFO")).toEqual(["server: cloudflare"]);
  });

  it("checks the home page of the URL given", async () => {
    expect(at(await run(good(), "https://www.example.com/some/page?x=1"), "PASS")).toContain(`${HOME} answers 200`);
  });

  it("refuses a URL that isn't absolute https", async () => {
    expect(at(await run(good(), "http://www.example.com/"), "FAIL")).toEqual(["not an absolute https URL: http://www.example.com/"]);
    expect(at(await run(good(), "www.example.com"), "FAIL")).toEqual(["not an absolute https URL: www.example.com"]);
  });

  it("stops when the home page doesn't answer", async () => {
    const results = await run(good({ [HOME]: new Error("timeout") }));
    expect(at(results, "FAIL")).toEqual([`no response from ${HOME}: timeout`]);
    expect(results).toHaveLength(1);
  });

  it("stops when the home page isn't 200", async () => {
    expect(at(await run(good({ [HOME]: { status: 500 } })), "FAIL")).toEqual([`${HOME} answers 500`]);
  });

  it("warns when the URL redirects, and checks the site it redirects to", async () => {
    const results = await run(good({ "https://example.com/": { status: 301, headers: { location: "/" } } }), "https://example.com/");
    expect(at(results, "WARN")).toEqual(["https://example.com/ redirects to https://example.com/: check the URL with the canonical host"]);
    const moved = await run(good(), "https://example.com/");
    expect(at(moved, "WARN")).toEqual([`https://example.com/ redirects to ${HOME}: check the URL with the canonical host`]);
    expect(at(moved, "FAIL")).toEqual([]);
  });

  it("stops when the site a URL redirects to doesn't answer", async () => {
    const results = await run(good({ [HOME]: new Error("refused") }), "https://example.com/");
    expect(at(results, "FAIL")).toEqual([`no response from ${HOME}: refused`]);
  });

  it("takes a 3xx without Location as the answer itself", async () => {
    expect(at(await run(good({ [HOME]: { status: 304 } })), "FAIL")).toEqual([`${HOME} answers 304`]);
  });

  it("requires the security headers on Cloudflare", async () => {
    const results = await run(good({ [HOME]: { status: 200, headers: { server: "cloudflare", "x-frame-options": "DENY" } } }));
    expect(at(results, "FAIL")).toEqual([
      "security headers — missing: Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, Referrer-Policy, Permissions-Policy",
    ]);
  });

  it("rejects HSTS preload", async () => {
    const headers = { ...HEADERS, "strict-transport-security": "max-age=31536000; includeSubDomains; preload" };
    expect(at(await run(good({ [HOME]: { status: 200, headers } })), "FAIL")).toEqual(["HSTS has preload (the standard uses no preload)"]);
  });

  it("only notes the headers on another host", async () => {
    const github = await run(good({ [HOME]: { status: 200, headers: { server: "GitHub.com" } } }));
    expect(at(github, "FAIL")).toEqual([]);
    expect(at(github, "INFO")).toEqual(["server: GitHub.com", expect.stringMatching(/^not served by Cloudflare/)]);
    const unnamed = await run(good({ [HOME]: { status: 200 } }));
    expect(at(unnamed, "INFO")[0]).toBe("server: not sent");
  });

  it("fails when production sends noindex", async () => {
    const headers = { ...HEADERS, "x-robots-tag": "noindex" };
    expect(at(await run(good({ [HOME]: { status: 200, headers } })), "FAIL")).toEqual([
      "the home page sends X-Robots-Tag: noindex (noindex leaking to production)",
    ]);
    const other = { ...HEADERS, "x-robots-tag": "max-image-preview:large" };
    expect(at(await run(good({ [HOME]: { status: 200, headers: other } })), "FAIL")).toEqual([]);
  });

  it("warns on a redirect that isn't permanent, goes elsewhere or is missing", async () => {
    const results = await run(good({
      "https://example.com/": { status: 302, headers: { location: HOME } },
      "http://example.com/": { status: 301, headers: { location: "https://example.com/" } },
      "https://example.com/llms.txt?prumo=1": { status: 301, headers: { location: HOME } },
      "http://www.example.com/": { status: 200 },
    }));
    expect(at(results, "WARN")).toEqual([
      `https://example.com/ → 302 ${HOME} (expected 301 to ${HOME})`,
      `http://example.com/ → 301 https://example.com/ (expected 301 to ${HOME})`,
      `https://example.com/llms.txt?prumo=1 → 301 ${HOME} (expected 301 to ${HOME}llms.txt?prumo=1)`,
      `http://www.example.com/ → 200 (expected 301 to ${HOME})`,
    ]);
  });

  it("accepts a 308 redirect", async () => {
    const results = await run(good({ "https://example.com/": { status: 308, headers: { location: HOME } } }));
    expect(at(results, "WARN")).toEqual([]);
  });

  it("checks only the http redirect on a host without www", async () => {
    const home = "https://example.org/";
    const results = await live({
      url: home,
      now: NOW,
      fetch: fake({
        [home]: { status: 200, headers: HEADERS },
        "http://example.org/": { status: 301, headers: { location: home } },
        [home + "robots.txt"]: { status: 200 },
        [home + "sitemap.xml"]: { status: 200 },
        [home + "llms.txt"]: { status: 200 },
        [home + ".well-known/security.txt"]: { status: 200, body: "Contact: x\nExpires: 2099-12-01T00:00:00Z" },
      }),
    });
    expect(results.results.filter((r) => r.level !== "PASS" && r.level !== "INFO")).toEqual([]);
    expect(results.results.map((r) => r.message)).toContain(`http://example.org/ → 301 ${home}`);
  });

  it("goes on when a redirect source doesn't answer", async () => {
    const results = await run(good({ "http://example.com/": new Error("reset") }));
    expect(at(results, "FAIL")).toEqual(["no response from http://example.com/: reset"]);
  });

  it("requires robots.txt, sitemap.xml and llms.txt", async () => {
    const results = await run(good({ [HOME + "sitemap.xml"]: { status: 404 }, [HOME + "llms.txt"]: new Error("reset") }));
    expect(at(results, "FAIL")).toEqual(["sitemap.xml answers 404", `no response from ${HOME}llms.txt: reset`]);
  });

  it("requires security.txt with Contact and Expires", async () => {
    const S = HOME + ".well-known/security.txt";
    const message = "/.well-known/security.txt answers 200 without Contact and Expires (RFC 9116)";
    expect(at(await run(good({ [S]: { status: 404 } })), "FAIL")).toEqual(["/.well-known/security.txt answers 404 without Contact and Expires (RFC 9116)"]);
    expect(at(await run(good({ [S]: { status: 200, body: "Expires: 2099-12-01T00:00:00Z" } })), "FAIL")).toEqual([message]);
    expect(at(await run(good({ [S]: { status: 200, body: "Contact: x" } })), "FAIL")).toEqual([message]);
    expect(at(await run(good({ [S]: new Error("reset") })), "FAIL")).toEqual([`no response from ${S}: reset`]);
  });

  it("fails an expired or undated security.txt and warns 60 days ahead", async () => {
    const S = HOME + ".well-known/security.txt";
    const expiring = (date: string) => good({ [S]: { status: 200, body: `Contact: x\nExpires: ${date}` } });
    expect(at(await run(expiring("2026-12-01T00:00:00Z")), "FAIL")).toEqual(["security.txt expires in -8 days"]);
    expect(at(await run(expiring("2027-01-20T00:00:00Z")), "WARN")).toEqual(["security.txt expires in 42 days"]);
    expect(at(await run(expiring("someday")), "FAIL")).toEqual(["security.txt Expires is not a date: someday"]);
  });

  it("warns when an unknown address isn't a 404", async () => {
    const missing = HOME + "prumo-this-page-does-not-exist";
    expect(at(await run(good({ [missing]: { status: 200 } })), "WARN")).toEqual(["an unknown address answers 200 (expected 404)"]);
    expect(at(await run(good({ [missing]: new Error("reset") })), "FAIL")).toEqual([`no response from ${missing}: reset`]);
  });

  it("uses the global fetch and the current date by default", async () => {
    const answer = fake(good());
    vi.stubGlobal("fetch", answer);
    const results = (await live({ url: HOME })).results;
    expect(at(results, "FAIL")).toEqual([]);
    expect(at(results, "PASS")).toContainEqual(expect.stringMatching(/^security\.txt expires in \d+ days$/));
  });
});
