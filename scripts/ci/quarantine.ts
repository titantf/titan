// tests/quarantine.json: a listed test still runs; its failure is reported
// but does not fail the run. Expired, malformed or more than QUARANTINE_MAX
// entries fail the run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestCase } from "./junit";
import { LEADING_DOT_SLASH } from "./junit";
import type { StepStatus } from "./step";
import { ROOT } from "./step";

export const QUARANTINE_FILE = "tests/quarantine.json";
export const QUARANTINE_MAX = 10;

export interface QuarantineEntry {
	expires: string;
	file: string;
	owner: string;
	reason: string;
	test: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const ENTRY_KEYS = ["test", "file", "owner", "reason", "expires"] as const;

export const today = () => new Date().toISOString().slice(0, 10);

/** The parsed list, or the error text when the file is missing or not JSON. */
export function readQuarantine(root = ROOT): unknown {
	try {
		return JSON.parse(readFileSync(join(root, QUARANTINE_FILE), "utf8"));
	} catch (error) {
		return { error: `${QUARANTINE_FILE}: ${(error as Error).message}` };
	}
}

/**
 * Problems that fail the run: a malformed list, more than QUARANTINE_MAX
 * entries, or an entry whose `expires` (YYYY-MM-DD) is before `now`.
 */
export function checkQuarantine(list: unknown, now: string): string[] {
	if (!Array.isArray(list)) {
		const error = (list as { error?: string } | null)?.error;
		return [error ?? `${QUARANTINE_FILE}: must be a JSON array`];
	}
	const problems: string[] = [];
	if (list.length > QUARANTINE_MAX) {
		problems.push(
			`${QUARANTINE_FILE}: ${list.length} entries, at most ${QUARANTINE_MAX}: fix or delete flaky tests instead of parking them`
		);
	}
	for (const [index, raw] of list.entries()) {
		const entry = (raw ?? {}) as Partial<Record<string, unknown>>;
		const label = `${QUARANTINE_FILE}[${index}]`;
		const missing = ENTRY_KEYS.filter(
			(key) => typeof entry[key] !== "string" || entry[key] === ""
		);
		if (missing.length > 0) {
			problems.push(`${label}: missing ${missing.join(", ")}`);
			continue;
		}
		const expires = entry.expires as string;
		if (!(DATE.test(expires) && Number.isFinite(Date.parse(expires)))) {
			problems.push(`${label}: expires "${expires}" is not YYYY-MM-DD`);
		} else if (expires < now) {
			problems.push(
				`${label}: "${entry.test}" (${entry.file}, owner ${entry.owner}) expired on ${expires}: fix the test or delete it`
			);
		}
	}
	return problems;
}

/** The well-formed entries (a malformed list fails in the quarantine step). */
export function quarantineEntries(list: unknown): QuarantineEntry[] {
	if (!Array.isArray(list)) {
		return [];
	}
	return list.filter((raw): raw is QuarantineEntry =>
		ENTRY_KEYS.every((key) => typeof raw?.[key] === "string")
	);
}

const fileMatches = (entryFile: string, caseFile: string) => {
	const want = entryFile.replaceAll("\\", "/").replace(LEADING_DOT_SLASH, "");
	return caseFile === want || caseFile.endsWith(`/${want}`);
};

export function isQuarantined(
	testCase: TestCase,
	entries: QuarantineEntry[]
): QuarantineEntry | undefined {
	return entries.find(
		(entry) =>
			fileMatches(entry.file, testCase.file) &&
			(entry.test === testCase.fullName || entry.test === testCase.name)
	);
}

/**
 * The status of a finished test step. A non-zero exit is forgiven only when
 * the report lists failures and every one of them is quarantined; a crash
 * with no failed test case stays a failure.
 */
export function judgeTestStep(
	exitCode: number,
	cases: TestCase[],
	entries: QuarantineEntry[]
): { quarantined: TestCase[]; status: StepStatus } {
	const failed = cases.filter((c) => c.failed);
	const quarantined = failed.filter((c) => isQuarantined(c, entries));
	if (exitCode === 0) {
		return { quarantined, status: "pass" };
	}
	if (failed.length > 0 && quarantined.length === failed.length) {
		return { quarantined, status: "warn" };
	}
	return { quarantined, status: "fail" };
}
