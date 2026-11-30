import { describe, expect, it } from "vitest";
import { allowsHost, directives } from "../src/csp.js";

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

describe("allowsHost", () => {
  const csp = "default-src 'self'; script-src 'self' https://www.googletagmanager.com; img-src https://*.example.com:443/img/";

  it("allows a host listed exactly, with scheme, port or path", () => {
    expect(allowsHost(csp, "www.googletagmanager.com", "script-src")).toBe(true);
    expect(allowsHost("script-src www.example.com", "www.example.com", "script-src")).toBe(true);
    expect(allowsHost("script-src https://www.example.com:8443/js/", "www.example.com", "script-src")).toBe(true);
  });

  it("refuses a lookalike host that only contains the name", () => {
    const lookalike = "script-src https://evilgoogletagmanager.com https://www.googletagmanager.com.evil.example";
    expect(allowsHost(lookalike, "www.googletagmanager.com", "script-src")).toBe(false);
  });

  it("allows subdomains through a *. wildcard, but not the bare domain", () => {
    expect(allowsHost(csp, "cdn.example.com", "img-src")).toBe(true);
    expect(allowsHost(csp, "example.com", "img-src")).toBe(false);
    expect(allowsHost(csp, "cdn.notexample.com", "img-src")).toBe(false);
  });

  it("allows any host through *, https: or http:", () => {
    for (const source of ["*", "https:", "http:"]) expect(allowsHost(`script-src ${source}`, "a.example", "script-src")).toBe(true);
  });

  it("ignores keywords and hashes", () => {
    expect(allowsHost("script-src 'self' 'sha256-abc=' 'none'", "self", "script-src")).toBe(false);
  });

  it("falls back to default-src when the directive is missing", () => {
    expect(allowsHost("default-src https://a.example", "a.example", "script-src")).toBe(true);
    expect(allowsHost("img-src https://a.example", "a.example", "script-src")).toBe(false);
  });

  it("looks in every directive when none is given", () => {
    expect(allowsHost(csp, "cdn.example.com")).toBe(true);
    expect(allowsHost(csp, "other.example")).toBe(false);
  });

  it("compares hosts case-insensitively", () => {
    expect(allowsHost("script-src HTTPS://CDN.Example.COM", "cdn.example.com", "script-src")).toBe(true);
    expect(allowsHost("script-src cdn.example.com", "CDN.example.com", "script-src")).toBe(true);
  });
});
