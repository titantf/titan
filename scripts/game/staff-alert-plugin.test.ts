// The plugins' own staff alerts (titan/staff-alert.inc, #3159): source pins. A stalled
// MvM wave or a skipped ban or role check reaches staff from every official server,
// also one without the `admin` capability. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	STAFF_ALERT_KINDS,
	StaffAlertBody,
} from "../../packages/game-contract/src/domains/server-staff-alert";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const SEND_RE = /TitanStaffAlert_Send\("(?<kind>\w+)"/gu;
const BODY_KEY_RE = /body\.Set(?:Int|String)\("(?<key>\w+)"/gu;
const KIND_LEN_RE = /char kind\[(?<size>\d+)\];/u;

/** Body of `name` (from its header to the next top-level closing brace). */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("staff alerts of the plugins", () => {
	const inc = read("include/titan/staff-alert.inc");
	const stall = read("titan-mvm/stall.sp");
	const sources = [
		stall,
		read("titan-admin/bans.sp"),
		read("titan-admin/late.sp"),
	];

	test("a stalled wave is sent whatever the server may do and whoever is on", () => {
		const report = fn(stall, "static void Stall_Report(");
		expect(report).toContain('TitanStaffAlert_Send("mvmStalled", reason);');
		expect(stall).not.toContain("capabilities");
		expect(stall).not.toContain("TitanAPI_Emit(");
	});

	test("every kind is one the website knows", () => {
		const kinds = sources.flatMap((s) =>
			[...s.matchAll(SEND_RE)].map((m) => m.groups?.kind ?? "")
		);
		expect(kinds.sort()).toEqual([
			"banCheckSkipped",
			"mvmStalled",
			"rolesCheckSkipped",
		]);
		const size = Number(KIND_LEN_RE.exec(inc)?.groups?.size);
		for (const kind of kinds) {
			expect(STAFF_ALERT_KINDS as readonly string[]).toContain(kind);
			expect(kind.length).toBeLessThan(size);
		}
	});

	test("the body is the one of the contract", () => {
		const post = fn(inc, "static void TitanStaffAlert_Post(");
		const keys = [...post.matchAll(BODY_KEY_RE)].map((m) => m.groups?.key);
		expect(keys).toEqual(["at", "kind", "message"]);
		expect(
			StaffAlertBody.safeParse({
				at: 1_790_000_000,
				kind: "mvmStalled",
				message: "no robot spawned for 180 s",
			}).success
		).toBe(true);
		expect(inc).toContain('#define STAFF_ALERT_ROUTE "/server/staff-alert"');
	});

	test("no answer is asked again, a refusal is not, and only a 200 is called sent", () => {
		const answer = fn(inc, "public void TitanStaffAlert_OnAnswer(");
		const sent = answer.indexOf("staff alert sent");
		expect(sent).toBeGreaterThan(answer.indexOf("if (status == 200)"));
		expect(sent).toBeLessThan(answer.indexOf("TitanStaffAlert_Again("));
		expect(answer).toContain(
			"if (status == 0 || status == 429 || status >= 500)"
		);
		const again = fn(inc, "static void TitanStaffAlert_Again(");
		expect(again).toContain("wait.tries >= STAFF_ALERT_TRIES");
		expect(again).toContain("CreateTimer(STAFF_ALERT_AGAIN,");
	});
});
