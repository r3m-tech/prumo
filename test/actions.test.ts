import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "../src/actions.js";

const saved = { ...process.env };
let written: string[];

beforeEach(() => {
  written = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...saved };
  process.exitCode = undefined;
});

function tempFile(): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "prumo-actions-")), "out");
  writeFileSync(file, "");
  return file;
}

describe("getInput", () => {
  it("reads INPUT_<NAME>, upper-cased with spaces as underscores, trimmed", () => {
    process.env["INPUT_IGNORE-UNUSED"] = "  a.png  ";
    process.env.INPUT_MY_INPUT = "x";
    expect(actions.getInput("ignore-unused")).toBe("a.png");
    expect(actions.getInput("my input")).toBe("x");
  });

  it("is empty when the input is not set", () => {
    delete process.env.INPUT_SITE;
    expect(actions.getInput("site")).toBe("");
  });
});

describe("getBooleanInput", () => {
  it("accepts the YAML 1.2 core spellings of true and false", () => {
    for (const value of ["true", "True", "TRUE"]) {
      process.env.INPUT_FLAG = value;
      expect(actions.getBooleanInput("flag")).toBe(true);
    }
    for (const value of ["false", "False", "FALSE"]) {
      process.env.INPUT_FLAG = value;
      expect(actions.getBooleanInput("flag")).toBe(false);
    }
  });

  it("rejects anything else, naming the input", () => {
    process.env.INPUT_FLAG = "yes";
    expect(() => actions.getBooleanInput("flag")).toThrow('Input "flag" must be true or false (got "yes")');
  });
});

describe("getMultilineInput", () => {
  it("returns one trimmed value per non-empty line", () => {
    process.env["INPUT_IGNORE-UNUSED"] = "a.png\n\n  b/*.svg  \n";
    expect(actions.getMultilineInput("ignore-unused")).toEqual(["a.png", "b/*.svg"]);
  });

  it("is empty when the input is not set", () => {
    delete process.env["INPUT_IGNORE-UNUSED"];
    expect(actions.getMultilineInput("ignore-unused")).toEqual([]);
  });
});

describe("setOutput", () => {
  it("appends a heredoc entry to GITHUB_OUTPUT", () => {
    process.env.GITHUB_OUTPUT = tempFile();
    actions.setOutput("failures", 2);
    actions.setOutput("note", "two\nlines");
    const text = readFileSync(process.env.GITHUB_OUTPUT, "utf8");
    expect(text).toMatch(/^failures<<(ghadelimiter_[0-9a-f-]+)\n2\n\1\nnote<<(ghadelimiter_[0-9a-f-]+)\ntwo\nlines\n\2\n$/);
  });

  it("fails clearly outside GitHub Actions", () => {
    delete process.env.GITHUB_OUTPUT;
    expect(() => actions.setOutput("failures", 0)).toThrow(/GITHUB_OUTPUT is not set/);
  });
});

describe("info", () => {
  it("writes a line to the log", () => {
    actions.info("0 FAIL");
    expect(written).toEqual(["0 FAIL\n"]);
  });
});

describe("error", () => {
  it("writes an error command with the annotation's title, file and line", () => {
    actions.error("broken reference", { title: "prumo", file: "docs/index.html", startLine: 12 });
    expect(written).toEqual(["::error title=prumo,file=docs/index.html,line=12::broken reference\n"]);
  });

  it("escapes the message and the properties", () => {
    actions.error("50% done\r\nnext", { title: "a:b,c", file: "" });
    expect(written).toEqual(["::error title=a%3Ab%2Cc::50%25 done%0D%0Anext\n"]);
  });
});

describe("warning", () => {
  it("writes a warning command, without properties when none are given", () => {
    actions.warning("CSP lacks base-uri");
    expect(written).toEqual(["::warning::CSP lacks base-uri\n"]);
  });
});

describe("setFailed", () => {
  it("sets exit code 1 and writes an error", () => {
    actions.setFailed("2 check(s) failed");
    expect(process.exitCode).toBe(1);
    expect(written).toEqual(["::error::2 check(s) failed\n"]);
  });
});

describe("writeSummary", () => {
  it("appends Markdown to GITHUB_STEP_SUMMARY", () => {
    process.env.GITHUB_STEP_SUMMARY = tempFile();
    actions.writeSummary("## Prumo");
    actions.writeSummary("0 FAIL");
    expect(readFileSync(process.env.GITHUB_STEP_SUMMARY, "utf8")).toBe("## Prumo\n0 FAIL\n");
  });

  it("does nothing outside GitHub Actions", () => {
    delete process.env.GITHUB_STEP_SUMMARY;
    expect(() => actions.writeSummary("## Prumo")).not.toThrow();
  });
});

describe("cell", () => {
  it("shows HTML as text, keeps the columns and the row on one line", () => {
    expect(actions.cell('add <meta http-equiv="x"> & a|b\r\nnext')).toBe('add &lt;meta http-equiv="x"&gt; &amp; a\\|b next');
  });

  it("escapes backslashes, so a \\| in the text can't break the column", () => {
    expect(actions.cell("a\\|b")).toBe("a\\\\\\|b");
  });
});
