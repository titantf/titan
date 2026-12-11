// The player docs (servers page) and docs/game/SERVER-STATUS.md quote the
// live-status timings; keep them in step with the constants. Pure.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	HEARTBEAT_LIVE_SECONDS,
	SERVER_LIVE_MAX_MISSES,
	SERVER_LIVE_POLL_SECONDS,
	SERVER_LIVE_SNAPSHOT_SECONDS,
} from "@hype/db";

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8").replace(/\s+/gu, " ");

const PLAYER_PAGE = read(
	"../../../../../fumadocs/content/docs/servers/index.mdx"
);
const DEV_DOC = read("../../../../../../docs/game/SERVER-STATUS.md");
const OFFLINE_SECONDS = SERVER_LIVE_MAX_MISSES * SERVER_LIVE_POLL_SECONDS;

describe("live status docs", () => {
	test("the servers page quotes the poll interval and the offline delay", () => {
		expect(PLAYER_PAGE).toContain(
			`for its status every ${SERVER_LIVE_POLL_SECONDS} seconds`
		);
		expect(PLAYER_PAGE).toContain(`within about ${OFFLINE_SECONDS} seconds`);
	});

	test("SERVER-STATUS.md quotes the poller, offline rule, snapshot and fallback", () => {
		expect(DEV_DOC).toContain(
			`Every ${SERVER_LIVE_POLL_SECONDS} s, every enabled server`
		);
		expect(DEV_DOC).toContain(
			`after ${SERVER_LIVE_MAX_MISSES} missed polls in a row (${OFFLINE_SECONDS} s)`
		);
		expect(DEV_DOC).toContain(
			`Every ${SERVER_LIVE_SNAPSHOT_SECONDS / 60} minutes, and 60 s after a map start`
		);
		expect(DEV_DOC).toContain(`live if under ${HEARTBEAT_LIVE_SECONDS} s old`);
	});
});
