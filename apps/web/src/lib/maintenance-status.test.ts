/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NOTHING_SET } from "./api-down-copy";
import {
	createStatusReader,
	DEFAULT_STATUS_FILE,
	parseStatusFile,
	resolveStatus,
	STALE_FILE_MS,
	STATUS_CACHE_MS,
} from "./maintenance-status";

const NOW = Date.parse("2026-12-09T02:00:00Z"); // 10:00 SGT
const AHEAD = "2026-12-09T16:30:00+08:00";
const PASSED = "2026-12-09T09:00:00+08:00";

describe("parseStatusFile", () => {
	test("both fields", () => {
		expect(
			parseStatusFile(JSON.stringify({ until: AHEAD, what: "importing data" }))
		).toEqual({ kind: "set", until: AHEAD, what: "importing data" });
	});

	test("both fields are optional", () => {
		expect(parseStatusFile("{}")).toEqual({
			kind: "set",
			until: null,
			what: null,
		});
	});

	test("a file saved with a byte-order mark still reads", () => {
		expect(parseStatusFile(`\uFEFF{"until":"${AHEAD}"}`)).toEqual({
			kind: "set",
			until: AHEAD,
			what: null,
		});
	});

	test("empty is nothing set", () => {
		expect(parseStatusFile("")).toEqual({ kind: "none" });
		expect(parseStatusFile(" \n")).toEqual({ kind: "none" });
	});

	test("broken is reported, never thrown", () => {
		expect(parseStatusFile("{until:")).toEqual({
			kind: "broken",
			reason: "not JSON",
		});
		expect(parseStatusFile("[1]").kind).toBe("broken");
		expect(parseStatusFile("null").kind).toBe("broken");
		expect(parseStatusFile('"importing"').kind).toBe("broken");
	});

	test("a phrase over 40 characters or a bad time is dropped", () => {
		expect(
			parseStatusFile(JSON.stringify({ until: "16:30", what: "x".repeat(41) }))
		).toEqual({ kind: "set", until: null, what: null });
	});
});

describe("resolveStatus", () => {
	test("a future time from the file", () => {
		expect(
			resolveStatus({ kind: "set", until: AHEAD, what: null }, "", NOW)
		).toEqual({ until: AHEAD, what: "importing data" });
	});

	test("a passed time from the file stays a planned stop (the screen says Back soon.)", () => {
		expect(
			resolveStatus(
				{ kind: "set", until: PASSED, what: "moving servers" },
				"",
				NOW
			)
		).toEqual({ until: PASSED, what: "moving servers" });
	});

	test("a file whose time passed over 6 h ago is a leftover: nothing set", () => {
		const leftover = "2026-12-08T19:59:00+08:00"; // 6 h 1 min before NOW
		expect(
			resolveStatus({ kind: "set", until: leftover, what: null }, "", NOW)
		).toEqual(NOTHING_SET);
		expect(
			resolveStatus({ kind: "set", until: leftover, what: null }, AHEAD, NOW)
		).toEqual({ until: AHEAD, what: "importing data" });
		expect(STALE_FILE_MS).toBe(6 * 3_600_000);
	});

	test("MAINTENANCE_ETA is the fallback for until", () => {
		expect(
			resolveStatus({ kind: "set", until: null, what: null }, AHEAD, NOW)
		).toEqual({ until: AHEAD, what: "importing data" });
		expect(resolveStatus({ kind: "none" }, AHEAD, NOW)).toEqual({
			until: AHEAD,
			what: "importing data",
		});
	});

	test("a passed or invalid MAINTENANCE_ETA alone is nothing set", () => {
		expect(resolveStatus({ kind: "none" }, PASSED, NOW)).toEqual(NOTHING_SET);
		expect(resolveStatus({ kind: "none" }, "soon", NOW)).toEqual(NOTHING_SET);
		expect(resolveStatus({ kind: "none" }, "", NOW)).toEqual(NOTHING_SET);
		expect(resolveStatus({ kind: "broken", reason: "x" }, "", NOW)).toEqual(
			NOTHING_SET
		);
	});
});

/** A reader on a real file in a temp folder, a hand-moved clock and a log. */
function setup(envEta = "") {
	const dir = mkdtempSync(join(tmpdir(), "titan-status-"));
	const path = join(dir, "maintenance.json");
	let clock = NOW;
	let reads = 0;
	const warnings: string[] = [];
	const read = createStatusReader({
		envEta: () => envEta,
		now: () => clock,
		path: () => path,
		read: (p) => {
			reads += 1;
			return readFileSync(p, "utf8");
		},
		warn: (message) => warnings.push(message),
	});
	return {
		advance: (ms: number) => {
			clock += ms;
		},
		cleanup: () => rmSync(dir, { force: true, recursive: true }),
		path,
		read,
		reads: () => reads,
		warnings,
		write: (text: string) => writeFileSync(path, text),
	};
}

describe("createStatusReader (the file on disk)", () => {
	test("missing file: nothing set, no log", () => {
		const s = setup();
		try {
			expect(s.read()).toEqual(NOTHING_SET);
			expect(s.warnings).toEqual([]);
		} finally {
			s.cleanup();
		}
	});

	test("empty file: nothing set, no log", () => {
		const s = setup();
		try {
			s.write("");
			expect(s.read()).toEqual(NOTHING_SET);
			expect(s.warnings).toEqual([]);
		} finally {
			s.cleanup();
		}
	});

	test("broken file: nothing set, logged at most once per 30 s", () => {
		const s = setup();
		try {
			s.write("{not json");
			for (let i = 0; i < 50; i += 1) {
				expect(s.read()).toEqual(NOTHING_SET);
				s.advance(500);
			}
			expect(s.warnings.length).toBe(1);
			expect(s.warnings[0]).toContain("not JSON");
			s.advance(STATUS_CACHE_MS);
			s.read();
			expect(s.warnings.length).toBe(2);
		} finally {
			s.cleanup();
		}
	});

	test("set, then cleared, without a restart (cached 30 s)", () => {
		const s = setup();
		try {
			expect(s.read()).toEqual(NOTHING_SET);
			s.write(JSON.stringify({ until: AHEAD, what: "importing data" }));
			s.advance(STATUS_CACHE_MS - 1);
			expect(s.read()).toEqual(NOTHING_SET); // still the cached answer
			s.advance(1);
			expect(s.read()).toEqual({ until: AHEAD, what: "importing data" });
			expect(s.reads()).toBe(2);
			rmSync(s.path);
			s.advance(STATUS_CACHE_MS);
			expect(s.read()).toEqual(NOTHING_SET);
		} finally {
			s.cleanup();
		}
	});

	test("a folder where the file should be is broken, not a throw", () => {
		const s = setup();
		try {
			mkdirSync(s.path);
			expect(s.read()).toEqual(NOTHING_SET);
			expect(s.warnings.length).toBe(1);
		} finally {
			s.cleanup();
		}
	});

	test("the env time fills a file without one", () => {
		const s = setup(AHEAD);
		try {
			s.write(JSON.stringify({ what: "moving servers" }));
			expect(s.read()).toEqual({ until: AHEAD, what: "moving servers" });
		} finally {
			s.cleanup();
		}
	});

	test("the default path", () => {
		expect(DEFAULT_STATUS_FILE).toBe("/run/titan-status/maintenance.json");
	});
});
