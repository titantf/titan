// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the rule it pins
// The Fireworks Show item (#1979): titan-consumables sells it, titan-seasonal
// plays it on the one fireworks engine. When it is refused, its 60 seconds and
// the wait are tested in SourcePawn (tests/seasonal-fireworks-item.sp); here is
// how the parts hold together: refused before the consume, given back when it
// cannot start, and ended by a won mission or New Year. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** A function of a plugin file, from its signature to the closing brace. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

const show = read("titan-consumables/fireworks.sp");
const results = read("titan-consumables/results.sp");
const rules = read("titan-consumables/slots_rules.sp");
const item = read("titan-seasonal/fireworks_item.sp");
const fireworks = read("titan-seasonal/fireworks.sp");
const victory = read("titan-seasonal/fireworks_victory.sp");
const newYear = read("titan-seasonal/newyear_show.sp");

describe("the Fireworks Show in titan-consumables", () => {
	test("a refusal comes before the consume, with a reason", () => {
		expect(body(rules, "bool Slots_CheckBatch(")).toContain(
			"return FireworksShow_CheckUsable(client);"
		);
		const check = body(show, "bool FireworksShow_CheckUsable(");
		expect(check).toContain("TitanSeasonal_CanStartFireworks(wait)");
		expect(check).toContain("The item was not consumed.");
		const refuse = body(show, "static void FireworksShow_Refuse(");
		const reasons = [
			...read("include/titan/common/fireworks.inc").matchAll(
				/^\t(?<name>TitanFireworks_\w+)/gmu
			),
		].map((m) => m[1]);
		expect(reasons).toHaveLength(7);
		// Ready is no refusal; Off is the default.
		for (const reason of reasons.slice(2)) {
			expect(refuse).toContain(`case ${reason}:`);
		}
	});

	test("it starts after the server's answer, and a failed start is a refund", () => {
		expect(body(results, "bool Results_WaitsForResult(")).toContain(
			"StrEqual(fn, FIREWORKS_FUNCTION)"
		);
		expect(body(results, "static bool Results_ApplyEffect(")).toContain(
			"FireworksShow_Apply(client)"
		);
		const apply = body(show, "bool FireworksShow_Apply(");
		const failed = apply.indexOf("return false;");
		expect(failed).toBeGreaterThan(
			apply.indexOf("TitanSeasonal_StartFireworks")
		);
		expect(failed).toBeLessThan(apply.indexOf("Titan_PrintPlainAll("));
	});

	test("who leaves before the answer gets it back", () => {
		// Every use that still waits is given back (#2446), except what the website
		// gives by itself: the Fireworks Show must not be one of those.
		const refund = read("titan-consumables/results_refund.sp");
		expect(body(refund, "void Results_OnLeaving(")).toContain(
			"Results_RefundWaiting(client);"
		);
		const waiting = body(refund, "static void Results_RefundWaiting(");
		expect(waiting).toContain("pending.state == CONSUME_WAIT");
		expect(waiting).toContain("!Results_IsServerSide(pending.func)");
		expect(waiting).toContain(
			"Results_Undelivered(client, eventId, pending.func);"
		);
		for (const given of ["Results_IsServerSide(", "Results_IsApiOnly("]) {
			expect(body(results, `bool ${given}`)).not.toContain(
				"FIREWORKS_FUNCTION"
			);
		}
		expect(
			body(read("titan-consumables.sp"), "public void OnClientDisconnect(")
		).toContain("Results_OnLeaving(client, false);");
	});

	test("it needs no running round", () => {
		expect(body(rules, "bool Slots_IgnoresRound(")).toContain(
			"FIREWORKS_FUNCTION"
		);
	});
});

describe("the Fireworks Show in titan-seasonal", () => {
	test("the start checks again and runs on the one timer and engine", () => {
		const start = body(item, "public any Native_StartFireworks(");
		expect(start.indexOf("Fireworks_ItemCheck(wait)")).toBeLessThan(
			start.indexOf("Fireworks_Run(")
		);
		expect(body(item, "void Fireworks_ItemTick(")).toContain(
			"Volley_Tick(NYShow_Kind(), stage);"
		);
		expect(item).not.toContain("CreateTimer(");
		expect(body(fireworks, "public Action Timer_Fireworks(")).toContain(
			"Fireworks_ItemTick();"
		);
	});

	test("a won mission and New Year take over", () => {
		const won = body(victory, "bool Fireworks_StartNearRed(");
		const stop = won.indexOf("Fireworks_Stop(");
		expect(stop).toBeGreaterThan(-1);
		expect(stop).toBeLessThan(won.indexOf("if (g_iFwUntil != 0)"));
		const begin = body(newYear, "void NYShow_Begin(");
		expect(begin).toContain("Fireworks_Stop(");
		expect(begin.indexOf("Fireworks_Stop(")).toBeLessThan(
			begin.indexOf("NYFx_ResetNumbers(")
		);
	});

	test("a round end or a new wave does not cut the minute", () => {
		expect(body(victory, "void Fireworks_StopNearRed(")).toContain(
			"if (!g_bFwItem)"
		);
	});

	test("its end clears the flag and starts the wait", () => {
		const stop = body(fireworks, "void Fireworks_Stop(");
		expect(stop).toContain("Fireworks_ItemDone(why);");
		expect(stop).toContain("g_bFwItem = false;");
		expect(body(item, "void Fireworks_ItemDone(")).toContain(
			"s_iFwItemReadyAt = Fw_ItemReadyAt(now);"
		);
		const plugin = read("titan-seasonal.sp");
		expect(plugin).toContain("Fireworks_OnMapEnd();");
		expect(plugin).toContain('Fireworks_Stop("stopped: plugin unloaded");');
	});
});
