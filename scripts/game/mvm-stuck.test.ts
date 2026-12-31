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
const spot = read("titan-mvm/stuck-spot.sp");
const walls = read("titan-mvm/walls.sp");
const charge = read("titan-mvm/charge.sp");
const chargePure = read("titan-mvm/charge-pure.sp");
const navfix = read("titan-mvm/navfix.sp");
const doors = read("titan-mvm/navfix-doors.sp");
const rows = read("titan-mvm/navfix-rows.sp");
const giants = read("titan-mvm/navfix-giants.sp");
const lifts = read("titan-mvm/navfix-lifts.sp");
const flags = read("titan-mvm/navfix-flags.sp");
const guide = read("titan-mvm/guide.sp");
const guideShow = read("titan-mvm/guide-show.sp");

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

interface Rules {
	boss: BossDecide;
	decide: Decide;
	known: Decide;
	later: (height: number, place: number, level: number) => boolean;
	moves: (moves: number, here: number, away: boolean) => number;
	near: (times: number) => number;
	rooted: (speed: number) => boolean;
}

type BossDecide = (seconds: number, keep: boolean, patient: boolean) => number;

/** stuck-pure.sp as JavaScript: its defines and its plain int, bool and float functions. */
function loadRules(): Rules {
	const code = pure
		.replace(/^#define (\w+) (\d+).*$/gm, "const $1 = $2;")
		.replace(/^stock (?:int|bool) (\w+)\(([^)]*)\)/gm, (_all, name, args) => {
			const names = String(args).replace(/\b(?:int|bool|float) /g, "");
			return `function ${name}(${names})`;
		});
	return new Function(
		`${code}\nreturn { boss: Stuck_BossDecide, decide: Stuck_Decide, later: Stuck_LaterRoom, known: Stuck_KnownDecide, moves: Stuck_Moves, near: Stuck_NearUnits, rooted: Stuck_Rooted };`
	)() as Rules;
}

/** A table or a script of a plugin source, from `head` up to the blank line behind it. */
function slice(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n\n", start));
}

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

const GORGE_ROW = /\t\t\[-?\d+(, -?\d+){8}\],/g;
const NAV_ROW = /\[-?\d+(,-?\d+){8}\]/g;
const ROW_MAP = /\t\{ "(\w+)", "[^"]+", "(#\d+)" \},/g;
const QUOTED = /"([^"]*)"/g;
const AT_HEIGHT = /"at"\t"-?\d+ -?\d+ (-?\d+)"/;
const LEVEL = /"level"\t"(\d+)"/;
const BOMB_TAG = /NAVFIX_GIANT_BOMB_TAG "\w*bomb_carrier"/;

describe("stuck MvM robots (#1543)", () => {
	const { boss, decide, known, later, moves, near, rooted } = loadRules();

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

	test("where the map held a robot before, the next one is moved after 4 s (#2085)", () => {
		expect(known(3, 1, 0, false, false)).toBe(LEAVE);
		expect(known(4, 1, 0, false, false)).toBe(MOVE);
		expect(known(60, 0, 0, false, false)).toBe(LEAVE);
		expect(known(20, 9, 0, false, true)).toBe(LEAVE);
		expect(known(20, 9, 0, true, false)).toBe(LEAVE);
		expect(known(4, 1, 1, false, false)).toBe(LEAVE);
	});

	test("a robot that walks back to the same place is moved further, then removed (#3209)", () => {
		// Moved 600 units away and back again: the first move still counts.
		expect(moves(1, 0, true)).toBe(0);
		expect(moves(1, 1, true)).toBe(1);
		expect(moves(0, 2, false)).toBe(2);
		expect(moves(1, 0, false)).toBe(1);
		expect(decide(10, 7, moves(0, 2, true), false, false)).toBe(REMOVE);
		expect([near(0), near(1), near(2)]).toEqual([64, 314, 564]);
		const move = body(stuck, "static void Stuck_Move(");
		expect(move).toContain("float(Stuck_NearUnits(back))");
		expect(body(stuck, "static void Stuck_Check(")).toContain(
			"Stuck_Moves(g_iStuckMoves[client], Stuck_TimesAt(client, at), away)"
		);
	});

	test("in a Machine Attacks boss fight a stuck plain robot goes, bosses and story helpers stay (#1873)", () => {
		expect(boss(19, false, false)).toBe(LEAVE);
		expect(boss(20, false, false)).toBe(REMOVE);
		expect(boss(29, false, true)).toBe(LEAVE);
		expect(boss(30, false, true)).toBe(REMOVE);
		expect(boss(600, true, false)).toBe(LEAVE);
		expect(body(stuck, "static void Stuck_CheckBoss(")).toContain(
			"bool keep = Stuck_IsBoss(client);"
		);
		const check = body(stuck, "static bool Stuck_IsBoss(");
		expect(check).toContain('"m_bIsMiniBoss"');
		// The health a mission gives a robot is not in its own prop (#3442).
		expect(check).toContain("Extras_MaxHealth(client) >= STUCK_KEEP_HEALTH");
		expect(check).not.toContain("Prop_Data");
		expect(body(stuck, "public Action Timer_Stuck(")).toContain(
			'Mvm_MapContains("mvm_ma_") && Guide_BossFight()'
		);
		expect(body(guide, "bool Guide_BossFight()")).toContain("step.boss");
	});

	test("a robot that waits for a later room of Machine Attacks episode 5 stays (#5434)", () => {
		const file = readFileSync(
			join(SCRIPTING, "../../../../custom/mvm/guide/guide_mvm_ma_ep5_3_v7.cfg"),
			"utf8"
		);
		const step = file.slice(file.indexOf('"giant_pyros"'));
		const place = Number(AT_HEIGHT.exec(step)?.[1]);
		const level = Number(LEVEL.exec(step)?.[1]);
		// Where the server log had them: the Giant Pyros' room, then the rooms above it.
		expect(later(930, place, level)).toBe(false);
		for (const height of [2000, 3500, 5100]) {
			expect(later(height, place, level)).toBe(true);
		}
		expect(later(-2000, place, level)).toBe(true);
		// Without the key every stuck robot counts, as on the other episodes.
		expect(later(5100, place, 0)).toBe(false);
		expect(body(stuck, "static void Stuck_CheckBoss(")).toContain(
			"Guide_LaterRoom(at[2])"
		);
		expect(body(guideShow, "bool Guide_LaterRoom(")).toContain(
			"Stuck_LaterRoom(height, step.at[2], step.level)"
		);
	});

	test("Adventure of 30 Wave moves a stuck robot like every other map and removes no giant", () => {
		expect(body(walls, "bool Walls_Watch()")).toContain(
			'(!Mvm_IsSpecial() || Mvm_MapContains("mvm_adventure_of_30wave"))'
		);
		expect(body(stuck, "public Action Timer_Stuck(")).not.toContain(
			"mvm_adventure_of_30wave"
		);
		expect(body(stuck, "bool Stuck_Keeps(")).toContain(
			'Mvm_MapContains("mvm_adventure_of_30wave") && Stuck_IsBoss(client)'
		);
		const remove = body(stuck, "static void Stuck_Check(")
			.split("case STUCK_REMOVE:")
			.at(-1);
		expect(remove?.replaceAll(/\s+/g, " ")).toStartWith(
			" { if (Stuck_Keeps(client)) { Stuck_Move("
		);
		expect(body(walls, "public Action Timer_Walls(")).toContain(
			"stuckFor >= WALLS_REMOVE_AFTER && !Stuck_Keeps(client)"
		);
	});

	test("an Elf that halts all along its path is removed after two moves (#2810)", () => {
		expect(stuck).toContain("#define STUCK_TINY_SCALE 0.1 ");
		expect(body(stuck, "static void Stuck_Check(")).toContain(
			'&& GetEntPropFloat(client, Prop_Send, "m_flModelScale") > STUCK_TINY_SCALE;'
		);
		// Never "away", so the moves add up wherever it halts next.
		expect(decide(10, 7, moves(2, 0, false), false, false)).toBe(REMOVE);
	});

	test("a robot that the mission gave no speed stays where it is", () => {
		// "move speed bonus" 0.01 on a Scout, 0.000001 on a Soldier boss.
		for (const speed of [0, 0.000_24, 1, 4]) {
			expect(rooted(speed)).toBe(true);
		}
		// A giant Heavy with a spinning Minigun, a Scout.
		for (const speed of [55, 115, 400]) {
			expect(rooted(speed)).toBe(false);
		}
		expect(body(stuck, "static bool Stuck_OnPurpose(")).toContain(
			'Stuck_Rooted(GetEntPropFloat(client, Prop_Send, "m_flMaxspeed"))'
		);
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
		expect(spot).toContain("key = from - left");
		expect(spot).toContain("if (left < gap || key <= 0 || key > most)");
		expect(body(spot, "bool Stuck_FindSpot(")).toContain(
			"Walls_Hull(client, mins, maxs)"
		);
	});

	test("a robot is never moved into a spawn room of the defenders (#5383)", () => {
		expect(body(spot, "bool Stuck_FindSpot(")).toContain(
			"&& !Stuck_InRedRoom(spot, mins, maxs)"
		);
		const room = body(spot, "static bool Stuck_InRedRoom(");
		// The robots' own rooms stay allowed: a robot can be stuck in there.
		expect(room).toContain("!= view_as<int>(TFTeam_Red)");
		// Behind the gate of Canyon Push the floor lies under the box of the room.
		expect(spot).toContain("#define STUCK_ROOM_RISE 32.0 ");
		expect(room).toContain("low[2] -= STUCK_ROOM_RISE;");
		expect(room).toContain("high[2] += STUCK_ROOM_RISE;");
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

	test("Skullcove's robots are not sent into the corner of the ledge at the right spawn (#4173)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_skullcove")');
		expect(navfix).toContain(
			"foreach (w in [[ledge, corner], [ledge, below], [middle, side]])"
		);
		expect(navfix).toContain("w[0].Disconnect(w[1])");
		// Only where the way in the middle is there to take instead.
		expect(navfix).toContain("ledge.IsConnected(middle, 4)");
	});

	test("Skullcove's robots are not sent over the railing or up the rock step (#5093)", () => {
		expect(navfix).toContain("Timer_NavFixSkullcoveSteps, _,");
		expect(navfix).toContain("from.Disconnect(to)");
		// Only where the other way is there to take instead.
		expect(navfix).toContain("!from.IsConnected(stays, 4)");
	});

	test("5Gorge's robots are not sent into the dead ends (#5095)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_5gorge")');
		const script = navfix.slice(
			navfix.indexOf("NAVFIX_5GORGE[] ="),
			navfix.indexOf('TitanNavFix_5Gorge()\\n";')
		);
		expect(script.match(GORGE_ROW)).toHaveLength(16);
		expect(script).toContain("from.Disconnect(to)");
		// Only where the other way is there to take instead.
		expect(script).toContain("!from.IsConnected(stays, 4)");
	});

	test("robots of six more maps are not sent into dead ends (#5106 to #5110, #5268)", () => {
		expect(body(navfix, "void NavFix_OnMapStart(")).toContain(
			"NavFix_RowsOnMapStart();"
		);
		const maps = [
			...slice(rows, "NAVFIX_ROW_MAPS[][][] =").matchAll(ROW_MAP),
		].map((m) => m.slice(1));
		expect(maps).toEqual([
			["mvm_adventure_of_30wave_ep2", "#5106"],
			["mvm_adventure_of_30wave_ep4", "#5107"],
			["mvm_airdrop", "#5108"],
			["mvm_bigrock", "#5109"],
			["mvm_ma_ep8", "#5110"],
			["mvm_canyonpush", "#5268"],
		]);
		// One block of rows for each map, in the same order: from, to, the way that stays.
		const blocks = slice(rows, "NAVFIX_ROWS[][] =").split("\t// ").slice(1);
		const counts = blocks.map((block) => block.match(NAV_ROW)?.length);
		expect(counts).toEqual([32, 17, 1, 12, 4, 16]);
		for (const block of blocks) {
			// VScript reads one list: a comma between rows, none after the last.
			const list = [...block.matchAll(QUOTED)].map((m) => m[1]).join("");
			const parsed = JSON.parse(`[${list}]`) as number[][];
			expect(parsed).toHaveLength(block.match(NAV_ROW)?.length ?? 0);
			// The function and the rows fit into the buffer.
			expect(list.length).toBeLessThan(2800);
			for (const row of parsed) {
				const points = [0, 3, 6].map((i) => row.slice(i, i + 3).join(" "));
				expect(new Set(points).size).toBe(3);
			}
		}
		const run = slice(rows, "NAVFIX_ROWS_RUN[] =");
		expect(run).toContain("from.Disconnect(to)");
		// Only where the other way is there to take instead.
		expect(run).toContain("!from.IsConnected(stays, 4)");
		expect(run.length).toBeLessThan(1200);
		expect(rows).toContain("#define NAVFIX_ROWS_SCRIPT 4096");
	});

	test("5Gorge's giants keep out of the low side ways of the robot spawn (#5095)", () => {
		expect(body(giants, "void NavFix_GiantsOnMapInit(")).toContain(
			"NavFix_Giants5Gorge();"
		);
		const own = body(giants, "static void NavFix_Giants5Gorge(");
		expect(own).toContain('avoid.Append("classname", "func_nav_avoid");');
		expect(own).toContain('avoid.Append("tags", NAVFIX_GIANT_BOMB_TAG);');
		// Another version of the map without that trigger stays as it is.
		expect(own).toContain("if (model[0] != '*')");
		expect(body(giants, "void NavFix_GiantsOnMapStart(")).toContain(
			"Mvm_MapContains(NAVFIX_GIANT_MAP_5GORGE)"
		);
	});

	test("Hellburg's giants are not sent through the window of the tower (#4182)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_hellburg")');
		expect(navfix).toContain("tower.Disconnect(window)");
		// Only where the tower has its other ways out.
		expect(navfix).toContain("tower.IsConnected(inside, 4)");
	});

	test("Rottenburg's giants are not sent down the corner of the ledge at the side spawn (#4212)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_rottenburg")');
		expect(navfix).toContain("corner.Disconnect(below)");
		// Only where the wide drop beside it is there to take instead.
		expect(navfix).toContain("ledge.IsConnected(under, 4)");
	});

	test("robot Spies do not hide in RED's spawn where the map misses the door filter (#4211, #4571)", () => {
		expect(body(main, "public void OnMapInit(")).toContain(
			"NavFix_OnMapInit(mapName);"
		);
		expect(navfix).toContain('#include "titan-mvm/navfix-doors.sp"');
		const init = body(doors, "void NavFix_OnMapInit(");
		// Only triggers that open a door, and only when the filter they ask for is not there.
		expect(init).toContain("NavFix_OpensDoor(entry)");
		expect(init).toContain("!NavFix_HasName(name)");
		expect(init).toContain(
			"entry.Update(key, NULL_STRING, NAVFIX_RED_FILTER);"
		);
		expect(init).toContain('"classname", "filter_activator_tfteam"');
		expect(init).toContain('"targetname", NAVFIX_RED_FILTER');
		expect(init).toContain('"TeamNum", "2"');
	});

	test("Uproar's robots are not sent into the crate (#4580)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_uproar")');
		expect(navfix).toContain(
			"foreach (w in [[crate, behind], [behind, crate]])"
		);
		// Only where the open way beside the crate is there to take instead.
		for (const way of [
			"crate.IsConnected(open, 4)",
			"open.IsConnected(crate, 4)",
			"open.IsConnected(behind, 4)",
			"behind.IsConnected(open, 4)",
		]) {
			expect(navfix).toContain(way);
		}
	});

	test("Citytower's giants keep out of the low tunnel, with the bomb too (#4581)", () => {
		expect(navfix).toContain('#include "titan-mvm/navfix-giants.sp"');
		expect(body(navfix, "void NavFix_OnMapStart(")).toContain(
			"NavFix_GiantsOnMapStart();"
		);
		expect(body(doors, "void NavFix_OnMapInit(")).toContain(
			"NavFix_GiantsOnMapInit(map);"
		);
		// TF2 shows a robot with the bomb only tags with this word in them.
		expect(giants).toMatch(BOMB_TAG);
		expect(giants).toContain("#define NAVFIX_GIANT_OVER 1.5 ");
		expect(body(giants, "public Action Timer_NavFixGiants(")).toContain(
			'"m_flModelScale") <= NAVFIX_GIANT_OVER'
		);
	});

	test("the lifts of pl_aquarius and plr_matterhorn turn their track in a safe way (#5765)", () => {
		expect(navfix).toContain('#include "titan-mvm/navfix-lifts.sp"');
		// Before the part that is for mvm_ maps only: these two are not.
		const init = body(doors, "void NavFix_OnMapInit(");
		expect(init.indexOf("NavFix_LiftsOnMapInit(map);")).toBeGreaterThan(0);
		expect(init.indexOf("NavFix_LiftsOnMapInit(map);")).toBeLessThan(
			init.indexOf('StrContains(map, "mvm_"')
		);
		// The maps' own line, as it is in their entities, and a line without NetProps.
		expect(lifts).toContain(
			'#define NAVFIX_LIFT_UNSAFE "NetProps.SetPropVector(self, `m_angRotation`, NetProps.GetPropVector(caller, `m_angRotation`))"'
		);
		expect(lifts).toContain(
			'#define NAVFIX_LIFT_SAFE "self.SetLocalAngles(caller.GetLocalAngles())"'
		);
		expect(body(lifts, "void NavFix_LiftsOnMapInit(")).toContain(
			"entry.Update(k, NULL_STRING, value);"
		);
	});

	test("a flag of an Attack on Teufort map does not make a robot bigger (#5842)", () => {
		expect(navfix).toContain('#include "titan-mvm/navfix-flags.sp"');
		// Before the part that is for mvm_ maps only.
		const init = body(doors, "void NavFix_OnMapInit(");
		expect(init.indexOf("NavFix_FlagsOnMapInit(map);")).toBeGreaterThan(0);
		expect(init.indexOf("NavFix_FlagsOnMapInit(map);")).toBeLessThan(
			init.indexOf('StrContains(map, "mvm_"')
		);
		const fix = body(flags, "void NavFix_FlagsOnMapInit(");
		// Other servers play these maps in their own mode, where the carrier is a giant.
		expect(fix).toContain('"plugins/aot.smx"');
		expect(fix).toContain("!FileExists(path)");
		// Only that one output: the flag's other outputs stay.
		expect(fix).toContain('StrContains(value, "SetModelScale", false) != -1');
		expect(fix).toContain("for (int k = entry.Length - 1; k >= 0; k--)");
	});

	test("Powerplant's biggest giants are not sent under the lintel of the doorway (#4225)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_powerplant")');
		expect(navfix).toContain(
			"foreach (w in [[north, door], [south, door], [east, door], [yard, corner], [corner, yard]])"
		);
		// Only where the wide opening beside the door is there to take instead.
		for (const way of [
			"north.IsConnected(beside, 4)",
			"beside.IsConnected(yard, 4)",
			"yard.IsConnected(wide, 4)",
			"wide.IsConnected(corner, 4)",
			"corner.IsConnected(south, 4)",
		]) {
			expect(navfix).toContain(way);
		}
	});

	test("Copper's robots are not sent to the barred window (#4226)", () => {
		expect(navfix).toContain('Mvm_MapContains("mvm_copper")');
		expect(navfix).toContain("a.Disconnect(sill)");
		expect(navfix).toContain("sill.GetSizeX() <= 30");
	});
});
