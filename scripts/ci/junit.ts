// JUnit reports of `bun test --reporter=junit`: the test cases of a report
// and the slowest tests of a run.
import { isAbsolute, join, relative } from "node:path";
import { ROOT } from "./step";

export const SLOWEST = 20;
/** A leading "./" of a relative path. */
export const LEADING_DOT_SLASH = /^\.\//u;
const FAILURE_TAG = /<(?:failure|error)\b/u;

export interface TestCase {
	failed: boolean;
	/** Repo-relative test file, forward slashes ("" when unknown). */
	file: string;
	/** Describe blocks and the test name, joined with " > ". */
	fullName: string;
	name: string;
	seconds: number;
}

const XML_ENTITIES: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	quot: '"',
};

function decodeXml(text: string): string {
	return text.replace(
		/&(?<entity>#x[0-9a-f]+|#\d+|[a-z]+);/giu,
		(whole, code: string) => {
			if (code.startsWith("#x") || code.startsWith("#X")) {
				return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
			}
			if (code.startsWith("#")) {
				return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
			}
			return XML_ENTITIES[code] ?? whole;
		}
	);
}

function attrs(text: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const match of text.matchAll(/(?<key>[\w:-]+)="(?<value>[^"]*)"/gu)) {
		out[match[1] ?? ""] = decodeXml(match[2] ?? "");
	}
	return out;
}

export function normalizeFile(file: string, cwd: string, root = ROOT): string {
	if (!file) {
		return "";
	}
	const path = isAbsolute(file) ? relative(root, file) : join(cwd, file);
	return path.replaceAll("\\", "/").replace(LEADING_DOT_SLASH, "");
}

const JUNIT_TOKEN =
	/<testsuite\b(?<suiteAttrs>[^>]*?)(?<selfClosing>\/?)>|<\/testsuite>|<testcase\b(?<caseAttrs>[^>]*?)(?:\/>|>(?<body>[\s\S]*?)<\/testcase>)/gu;

/**
 * The test cases of a `bun test --reporter=junit` file. Nested <testsuite>
 * elements are the file and its describe blocks; `cwd` is the folder the
 * tests ran in (file paths in the report are relative to it).
 */
export function parseJunit(xml: string, cwd = "."): TestCase[] {
	const cases: TestCase[] = [];
	const stack: Record<string, string>[] = [];
	for (const match of xml.matchAll(JUNIT_TOKEN)) {
		const [whole, suiteAttrs, selfClosing, caseAttrs, body] = match;
		if (whole.startsWith("</testsuite")) {
			stack.pop();
			continue;
		}
		if (suiteAttrs !== undefined) {
			if (selfClosing !== "/") {
				stack.push(attrs(suiteAttrs));
			}
			continue;
		}
		const test = attrs(caseAttrs ?? "");
		// The outermost <testsuite> is the file (the root is <testsuites>);
		// the ones under it are the describe blocks.
		const file = test.file || stack[0]?.file || stack[0]?.name || "";
		const describes = stack
			.slice(1)
			.map((suite) => suite.name ?? "")
			.filter(Boolean);
		const name = test.name || "";
		cases.push({
			failed: FAILURE_TAG.test(body ?? ""),
			file: normalizeFile(file, cwd),
			fullName: [...describes, name].join(" > "),
			name,
			seconds: Number.parseFloat(test.time || "0") || 0,
		});
	}
	return cases;
}

export function slowest(cases: TestCase[], count = SLOWEST): string {
	const top = [...cases].sort((a, b) => b.seconds - a.seconds).slice(0, count);
	if (top.length === 0) {
		return "\nSlowest tests: no JUnit report was read";
	}
	return [
		`\nSlowest ${top.length} tests`,
		...top.map(
			(c) =>
				`${c.seconds.toFixed(2).padStart(8)}s  ${c.file || "?"} > ${c.fullName}`
		),
	].join("\n");
}
