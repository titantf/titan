// The player docs pages (apps/fumadocs/content/docs) for the suites that pin
// them to the server's rules (docs-parity*.test.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DOCS = join(import.meta.dir, "../../../fumadocs/content/docs");

/**
 * The source of one docs page, by path under content/docs, with LF line ends
 * (a Windows checkout has CRLF; the suites quote multi-line text with LF).
 */
export const doc = (path: string) =>
	readFileSync(join(DOCS, path), "utf8").replace(/\r\n/gu, "\n");

/** Cents as the docs write dollars: "$5", "$0.30", "$1,250". */
export const usd = (cents: number) =>
	`$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 })}`;
