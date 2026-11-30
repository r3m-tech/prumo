export type Level = "FAIL" | "WARN" | "INFO" | "PASS";

export interface Result {
  level: Level;
  message: string;
  /** Path relative to the site folder, when the result points at a file. */
  file?: string;
  line?: number;
}

export class Report {
  readonly results: Result[] = [];

  add(level: Level, message: string, file?: string, line?: number): void {
    const r: Result = { level, message };
    if (file !== undefined) r.file = file;
    if (line !== undefined) r.line = line;
    this.results.push(r);
  }

  fail(message: string, file?: string, line?: number): void {
    this.add("FAIL", message, file, line);
  }

  warn(message: string, file?: string, line?: number): void {
    this.add("WARN", message, file, line);
  }

  info(message: string, file?: string, line?: number): void {
    this.add("INFO", message, file, line);
  }

  pass(message: string): void {
    this.add("PASS", message);
  }

  /** PASS when `good`, otherwise `level` (FAIL by default). */
  check(good: boolean, message: string, level: Level = "FAIL", file?: string): void {
    this.add(good ? "PASS" : level, message, good ? undefined : file);
  }

  count(level: Level): number {
    return this.results.filter((r) => r.level === level).length;
  }

  format(): string {
    // one line per result, always starting with its level: text taken from the audited site can't
    // start a line of its own, so it can't become a workflow command (::error::, ::add-mask::…)
    const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");
    const lines = this.results.map((r) => {
      const where = r.file ? ` (${oneLine(r.file)}${r.line ? `:${r.line}` : ""})` : "";
      return `${r.level.padEnd(4)}  ${oneLine(r.message)}${where}`;
    });
    const infos = this.count("INFO");
    lines.push(
      "",
      `${this.count("FAIL")} FAIL, ${this.count("WARN")} WARN, ${this.count("PASS")} PASS` +
        (infos ? `, ${infos} INFO` : ""),
    );
    return lines.join("\n");
  }
}
