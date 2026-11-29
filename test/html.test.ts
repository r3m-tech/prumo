import { describe, expect, it } from "vitest";
import { parsePage } from "../src/html.js";

describe("parsePage", () => {
  it("survives a page cut off inside a tag", () => {
    // htmlparser2 then reports the close of a tag it never opened (<span>): it is ignored
    const page = parsePage('<h1>Hello<span class="');
    expect(page.headings).toEqual([{ level: 1, text: "Hello", line: 1 }]);
  });
});
