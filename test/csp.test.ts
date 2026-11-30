import { describe, expect, it } from "vitest";
import { allowsHost, cspFromHeaders, directives, effectiveSources, SCRIPT_DIRECTIVES, strictDynamic, STYLE_DIRECTIVES } from "../src/csp.js";

describe("directives", () => {
  it("splits a policy into directives and their sources", () => {
    const parsed = directives("default-src 'self'; script-src 'self' https://cdn.example.com;");
    expect(parsed.get("default-src")).toEqual(["'self'"]);
    expect(parsed.get("script-src")).toEqual(["'self'", "https://cdn.example.com"]);
    expect(parsed.size).toBe(2);
  });

  it("keeps the first occurrence of a repeated directive, as browsers do", () => {
    expect(directives("script-src a.example; script-src b.example").get("script-src")).toEqual(["a.example"]);
  });

  it("reads directive names case-insensitively", () => {
    expect(directives("Script-Src a.example").get("script-src")).toEqual(["a.example"]);
  });
});

describe("effectiveSources", () => {
  it("takes the first directive of the chain the policy has", () => {
    const csp = "default-src 'self'; script-src a.example; script-src-elem b.example";
    expect(effectiveSources(csp, SCRIPT_DIRECTIVES)).toEqual(["b.example"]);
    expect(effectiveSources("default-src 'self'; script-src a.example", SCRIPT_DIRECTIVES)).toEqual(["a.example"]);
    expect(effectiveSources("default-src 'self'", SCRIPT_DIRECTIVES)).toEqual(["'self'"]);
  });

  it("is undefined when no directive of the chain is there", () => {
    expect(effectiveSources("img-src 'self'", SCRIPT_DIRECTIVES)).toBeUndefined();
  });
});

describe("strictDynamic", () => {
  it("is true when the effective script directive has 'strict-dynamic'", () => {
    expect(strictDynamic("script-src 'strict-dynamic' 'sha256-x='", SCRIPT_DIRECTIVES)).toBe(true);
    expect(strictDynamic("script-src 'self'", SCRIPT_DIRECTIVES)).toBe(false);
    expect(strictDynamic("img-src 'self'", SCRIPT_DIRECTIVES)).toBe(false);
  });
});

describe("allowsHost", () => {
  const csp = "default-src 'self'; script-src 'self' https://www.googletagmanager.com; img-src https://*.example.com:443/img/ https:";

  it("allows a host listed exactly, with scheme, port or path", () => {
    expect(allowsHost(csp, "www.googletagmanager.com", SCRIPT_DIRECTIVES)).toBe(true);
    expect(allowsHost("script-src www.example.com", "www.example.com", SCRIPT_DIRECTIVES)).toBe(true);
    expect(allowsHost("script-src https://www.example.com:8443/js/", "www.example.com", SCRIPT_DIRECTIVES)).toBe(true);
  });

  it("ignores the port of the host it checks", () => {
    expect(allowsHost("script-src https://cdn.example.net:8443", "cdn.example.net:8443", SCRIPT_DIRECTIVES)).toBe(true);
  });

  it("refuses a lookalike host that only contains the name", () => {
    const lookalike = "script-src https://evilgoogletagmanager.com https://www.googletagmanager.com.evil.example";
    expect(allowsHost(lookalike, "www.googletagmanager.com", SCRIPT_DIRECTIVES)).toBe(false);
  });

  it("checks only the directive that governs the load, not any directive", () => {
    // allowed for images (https:), but scripts follow script-src
    expect(allowsHost(csp, "cdn.example.net", SCRIPT_DIRECTIVES)).toBe(false);
    expect(allowsHost(csp, "cdn.example.net", ["img-src"])).toBe(true);
    expect(allowsHost("style-src https://fonts.example", "fonts.example", STYLE_DIRECTIVES)).toBe(true);
    expect(allowsHost("style-src https://fonts.example", "fonts.example", SCRIPT_DIRECTIVES)).toBe(true); // no script directive: unrestricted
  });

  it("follows script-src-elem before script-src, as browsers do for <script>", () => {
    expect(allowsHost("script-src-elem 'self'; script-src https://a.example", "a.example", SCRIPT_DIRECTIVES)).toBe(false);
    expect(allowsHost("script-src-elem https://a.example; script-src 'self'", "a.example", SCRIPT_DIRECTIVES)).toBe(true);
  });

  it("allows subdomains through a *. wildcard, but not the bare domain", () => {
    const img = "img-src https://*.example.com";
    expect(allowsHost(img, "cdn.example.com", ["img-src"])).toBe(true);
    expect(allowsHost(img, "example.com", ["img-src"])).toBe(false);
    expect(allowsHost(img, "cdn.notexample.com", ["img-src"])).toBe(false);
  });

  it("allows any host through *, https: or http:", () => {
    for (const source of ["*", "https:", "http:"]) expect(allowsHost(`script-src ${source}`, "a.example", SCRIPT_DIRECTIVES)).toBe(true);
  });

  it("lets 'self' allow the site's own host, and only it", () => {
    expect(allowsHost("script-src 'self'", "www.example.com", SCRIPT_DIRECTIVES, "www.example.com")).toBe(true);
    expect(allowsHost("script-src 'self'", "cdn.example.com", SCRIPT_DIRECTIVES, "www.example.com")).toBe(false);
    expect(allowsHost("script-src 'none'", "www.example.com", SCRIPT_DIRECTIVES, "www.example.com")).toBe(false);
    expect(allowsHost("script-src 'self'", "self", SCRIPT_DIRECTIVES)).toBe(false);
  });

  it("ignores host sources under 'strict-dynamic'", () => {
    expect(allowsHost("script-src 'strict-dynamic' https://a.example", "a.example", SCRIPT_DIRECTIVES)).toBe(false);
  });

  it("allows everything when no directive of the chain restricts it", () => {
    expect(allowsHost("img-src 'self'", "a.example", SCRIPT_DIRECTIVES)).toBe(true);
  });

  it("compares hosts case-insensitively", () => {
    expect(allowsHost("script-src HTTPS://CDN.Example.COM", "cdn.example.com", SCRIPT_DIRECTIVES)).toBe(true);
    expect(allowsHost("script-src cdn.example.com", "CDN.example.com", SCRIPT_DIRECTIVES)).toBe(true);
  });
});

describe("cspFromHeaders", () => {
  it("takes the CSP of the /* block, wherever it is", () => {
    const text = "/404.html\n  Content-Security-Policy: default-src 'none'\n\n/*\n  X-Frame-Options: DENY\n  Content-Security-Policy: default-src 'self'\n";
    expect(cspFromHeaders(text)).toBe("default-src 'self'");
  });

  it("falls back to the first CSP, and reads the header name case-insensitively", () => {
    expect(cspFromHeaders("# headers\n/assets/*\n  content-security-policy: default-src 'self'  \n")).toBe("default-src 'self'");
  });

  it("is undefined when there is no CSP", () => {
    expect(cspFromHeaders("/*\n  X-Frame-Options: DENY\n")).toBeUndefined();
  });
});
