/**
 * The few GitHub Actions runner calls Prumo makes, written against the documented protocol
 * (INPUT_* variables, the GITHUB_OUTPUT and GITHUB_STEP_SUMMARY files, `::error::` workflow
 * commands) instead of @actions/core, which bundles an HTTP client (undici) Prumo never uses.
 * https://docs.github.com/actions/reference/workflows-and-actions/workflow-commands
 */
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { EOL } from "node:os";

/** An input as the runner passes it (INPUT_<NAME>), trimmed; "" when not set. */
export function getInput(name: string): string {
  return (process.env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] ?? "").trim();
}

/** A boolean input: true/True/TRUE or false/False/FALSE (YAML 1.2 core schema), else an error. */
export function getBooleanInput(name: string): boolean {
  const value = getInput(name);
  if (["true", "True", "TRUE"].includes(value)) return true;
  if (["false", "False", "FALSE"].includes(value)) return false;
  throw new TypeError(`Input "${name}" must be true or false (got "${value}")`);
}

/** A multi-line input: one value per non-empty line, trimmed. */
export function getMultilineInput(name: string): string[] {
  return getInput(name).split("\n").map((line) => line.trim()).filter(Boolean);
}

/**
 * Appends `name=value` to GITHUB_OUTPUT, in its heredoc form (the delimiter never occurs in the
 * value). Without GITHUB_OUTPUT (outside Actions, or a runner too old for output files) the output
 * is skipped with a note, so a clean audit doesn't fail for it.
 */
export function setOutput(name: string, value: string | number): void {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) {
    info(`output ${name}=${value} not set: GITHUB_OUTPUT is missing`);
    return;
  }
  const delimiter = `ghadelimiter_${randomUUID()}`;
  appendFileSync(file, `${name}<<${delimiter}${EOL}${value}${EOL}${delimiter}${EOL}`);
}

export interface Annotation {
  title?: string;
  file?: string;
  startLine?: number;
}

/** A line in the job log. */
export function info(message: string): void {
  process.stdout.write(message + EOL);
}

/** An error annotation (on the file and line when given). */
export function error(message: string, annotation: Annotation = {}): void {
  command("error", annotation, message);
}

/** A warning annotation (on the file and line when given). */
export function warning(message: string, annotation: Annotation = {}): void {
  command("warning", annotation, message);
}

/** Fails the step: an error annotation, and exit code 1 when the process ends. */
export function setFailed(message: string): void {
  process.exitCode = 1;
  error(message);
}

/** Appends Markdown to the job summary (GITHUB_STEP_SUMMARY); a no-op outside Actions. */
export function writeSummary(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, markdown + EOL);
}

/**
 * A Markdown table cell that shows the text as is: Markdown punctuation is backslash-escaped (no
 * links, images, emphasis or code spans), HTML is shown as text, and the row stays one line.
 */
export function cell(text: string): string {
  return text
    .replace(/[\\`*_[\]()!#~|<>&]/g, (c) => (c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === "&" ? "&amp;" : `\\${c}`))
    .replace(/\r\n?|\n/g, " ");
}

function command(name: string, annotation: Annotation, message: string): void {
  const props = Object.entries({ title: annotation.title, file: annotation.file, line: annotation.startLine })
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${escapeProperty(String(value))}`)
    .join(",");
  process.stdout.write(`::${name}${props ? ` ${props}` : ""}::${escapeData(message)}${EOL}`);
}

function escapeData(text: string): string {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function escapeProperty(text: string): string {
  return escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C");
}
