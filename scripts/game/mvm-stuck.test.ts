// MvM robots that try to walk and get nowhere no longer hold up a wave
// (titantf/titan#1543): who counts as stuck, who is left alone, when a robot
// is moved or removed, the size of charged giants and the Estate spawn corner.
// The rules of titan-mvm/stuck-pure.sp are run here as they are; the rest is
// source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const main = read("titan-mvm.sp");
const pure = read("titan-mvm/stuck-pure.sp");
const stuck = read("titan-mvm/stuck.sp");
const charge = read("titan-mvm/charge.sp");
const chargePure = read("titan-mvm/charge-pure.sp");
const navfix = read("titan-mvm/navfix.sp");

const LEAVE = 0;
const MOVE = 1;
const REMOVE = 2;

type Decide = (
	still: number,
	reports: number,
	moves: number,
	worker: boolean,
	patient: boolean
) => number;

/** stuck-pure.sp as JavaScript: its defines and its plain int and bool functions. */
function loadDecide(): Decide {
	const code = pure
		.replace(/^#define (\w+) (\d+).*$/gm, "const $1 = $2;")
		.replace(/^stock int (\w+)\(([^)]*)\)/gm, (_all, name, args) => {
			const names = String(args).replace(/\b(?:int|bool) /g, "");
			return `function ${name}(${names})`;
		});
	return new Function(`${code}\nreturn Stuck_Decide;`)() as Decide;
}

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("stuck MvM robots (#1543)", () => {
	const decide = loadDecide();

	test("a robot that walks and gets nowhere for 10 s is moved, twice, then removed", () => {
		expect(decide(9, 7, 0, false, false)).toBe(LEAVE);
		expect(decide(10, 7, 0, false, false)).toBe(MOVE);
		expect(decide(10, 7, 1, false, false)).toBe(MOVE);
		expect(decide(10, 7, 2, false, false)).toBe(REMOVE);
	});

	test("a robot that stands on purpose is left alone however long it stands", () => {
		for (const still of [10, 60, 600]) {
			expect(decide(still, 0, 0, false, false)).toBe(LEAVE);
			expect(decide(still, 0, 2, true, false)).toBe(LEAVE);
			expect(decide(still, 2, 2, false, false)).toBe(LEAVE);
		}
	});

	test("Snipers, Engineers, Spies and Medics get 20 s, a door or a defender in the way 30 s", () => {
		expect(decide(19, 15, 0, true, false)).toBe(LEAVE);
		expect(decide(20, 15, 0, true, false)).toBe(MOVE);
		expect(decide(29, 25, 0, false, true)).toBe(LEAVE);
		expect(decide(30, 25, 0, false, true)).toBe(MOVE);
	});

	test("legends, taunts, stuns and the bomb at the hatch are left out", () => {
		expect(body(stuck, "public Action Timer_Stuck(")).toContain(
			"!Walls_IsRobot(client)"
		);
		const purpose = body(stuck, "static bool Stuck_OnPurpose(");
		for (const part of [
			"TFCond_Taunting",
			"TFCond_Dazed",
			"FL_FROZEN",
			"MOVETYPE_NONE",
			"Stuck_AtHatch(client, at)",
		]) {
			expect(purpose).toContain(part);
		}
	});

	test("a move only goes ahead on the way to the hatch, never on top of it", () => {
		expect(stuck).toContain("key = from - left");
		expect(stuck).toContain("if (left < gap || key <= 0 || key > most)");
		expect(body(stuck, "static bool Stuck_FindSpot(")).toContain(
			"Walls_Hull(client, mins, maxs)"
		);
	});

	test("a charged giant is no bigger than TF2's biggest and only grows where it has room", () => {
		expect(chargePure).toContain("#define CHARGE_MAX_GIANT_SCALE 1.9\n");
		expect(body(charge, "void Charge_Apply(")).toContain(
			"if (Charge_HasRoom(client, scale))"
		);
	});

	test("the watch and the Estate nav fix are hooked into the plugin", () => {
		for (const call of [
			"Stuck_Init();",
			"Stuck_OnMapStart();",
			"Stuck_OnDisconnect(client);",
			"NavFix_OnMapStart();",
		]) {
			expect(main).toContain(`\t${call}\n`);
		}
		expect(navfix).toContain('Mvm_MapContains("mvm_estate")');
		expect(navfix).toContain("a.Disconnect(corner)");
	});
});
