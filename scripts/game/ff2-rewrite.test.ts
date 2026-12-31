// Freak Fortress 2 Rewrite 1.3.319 on the Hub's vsh_ and ff2_ maps (titantf/titan#626): the pinned
// release, what setup-addons.sh installs from it, the map config that loads it, titan's boss balance
// and tf2x10's FF2 include. Static checks of the repo files. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ff2BossList } from "../../apps/server/src/services/content/ff2-pack";

const WEAPON_CFG = /loadout\.cfg"|weapons_\w+\.cfg"/u;
const CFG_EXT = /\.cfg$/u;
const REWRITE_ABILITIES = /"plugin_name"\s+"ff2r_default_abilities"/u;
const OLD_ABILITIES = /ff2_dynamic_defaults|ffbat_defaults/u;
const LINE_COMMENT = /\/\/.*/gu;
const BLANKS = /\s+/gu;
const SLOW_MOTION = /"rage_(?:matrix_attack|dodge_hitscan)|"timescale"/iu;
const OWN_ABILITY =
	/^\t"(?<ability>\w+)"\s*\n\t\{[^}]*"plugin_name"\s+"titan-ff2-abilities"/gmu;
const TEN_LIVES = /"lives"\s+"10"/u;
const NO_MANA = /^\s*"nomana"/mu;
const MANA_OFF = /^\s*"manarate"\s+"0\.0"/mu;
const LIMIT = /^\s*"limit"/mu;
const EMPTY_BOSS = /^\t\t"\w+"$(?!\n\t\t\{)/mu;
const BANNER = /"rage giving scale" "0\.60"/gu;
const MULTI_MELEE = /"special_cbs_multimelee"\s*\{([^}]*)\}/u;
const STUN = /\n\t"rage_stun"\s*\{([^}]*)\}/u;
const DELAY = /"delay"\s+"([\d.]+)"/u;
const SPECIAL = /^\t"special"\s+"(\d+)"/mu;
const ROUND_TIME = /^tf_arena_round_time\s+"(\d+)"/mu;
const NUMBERED = /^\s*"\d+"\s+"(\d+)"/gmu;

const GAME = join(import.meta.dir, "..", "..", "game");
const SM = "tf/addons/sourcemod";
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const RELEASE =
	"https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite/releases/download/1.3.319";
const PINS: Record<string, string> = {
	"New-Install-Package-1.3.319.zip":
		"08ce8ab9d53809f1f5d7b8fb899d73ee1e481973f690bf03bdfbe5eeeccc48a4",
	"Blitzkrieg-DLC.zip":
		"ec849e7c718960ebfd0523186f00bea8c5697fb9c3663a73865b46cc30335d05",
	"Epic-Scout-DLC.zip":
		"831ab484224573e6c671b400ad31caf5e1545c60fdbe8e3cc9df89727b29bbd0",
	"Gray-Mann-DLC.zip":
		"0a70b6673a5b6d1b54526c1fb6308f96453e2bf7eeab05ae48ccec54c3884a34",
};
const TITAN_BOSSES = [
	"brutal_sniper_hale",
	"demopan",
	"easterbunny",
	"gentlespy",
	"hhh_hale",
	"ninjaspy",
	"saxtonhale",
	"seeldier",
	"seeman",
	"vagineer_hale",
];
const PACK_BOSSES = ["blitzkrieg", "epicscout", "graymann"];
// his config stays, the list leaves him out for now (#4710)
const OUT = "graymann";
// the release's values for the three packs and for its standard boss, which titan's curves replace
const PACK_UPSTREAM: Record<string, Record<string, string>> = {
	blitzkrieg: {
		health_formula: "(((800*n)^1.035)+4000)/5",
		ragedamage: "(50*n)+2000",
	},
	epicscout: { health_formula: "(800*n)^1.035", ragedamage: "4000-(30*n)" },
	graymann: { health_formula: "(800*n)^1.035", ragedamage: "-1" },
};
const STANDARD: Record<string, string> = {
	health_formula: "((800*n)^1.035)+1000",
	ragedamage: "(40*n)+1800",
};
// every boss has three times the health of titan's curve and needs twice its damage for a rage (#5319)
const TIMES: Record<string, number> = { health_formula: 3, ragedamage: 2 };
const topValue = (cfg: string, key: string) =>
	new RegExp(`^\\t"${key}"\\s+"([^"]+)"`, "mu").exec(cfg)?.[1] ?? "";

const TOKEN = /\d+(?:\.\d+)?|[n()+\-*/^]/gu;

// FF2 Rewrite's formula grammar (formula_parser.sp): + - below * / below a left-to-right ^, n = players
function formula(src: string, n: number): number {
	const tokens = src.match(TOKEN) ?? [];
	expect(tokens.join("")).toBe(src.replaceAll(" ", ""));
	let i = 0;
	const factor = (): number => {
		const tok = tokens[i];
		i += 1;
		if (tok === "n") {
			return n;
		}
		if (tok === "(") {
			const value = sum();
			i += 1;
			return value;
		}
		return Number(tok);
	};
	const power = (): number => {
		let value = factor();
		while (tokens[i] === "^") {
			i += 1;
			value **= factor();
		}
		return value;
	};
	const product = (): number => {
		let value = power();
		while (tokens[i] === "*" || tokens[i] === "/") {
			const op = tokens[i];
			i += 1;
			value = op === "*" ? value * power() : value / power();
		}
		return value;
	};
	function sum(): number {
		let value = product();
		while (tokens[i] === "+" || tokens[i] === "-") {
			const op = tokens[i];
			i += 1;
			value = op === "+" ? value + product() : value - product();
		}
		return value;
	}
	const value = sum();
	expect(i).toBe(tokens.length);
	return value;
}
const FF2_PLUGINS = [
	"freak_fortress_2",
	"ff2r_default_abilities",
	"ff2r_epic_abilities",
	"ff2r_gray_abilities",
	"ff2r_danmaku_abilities",
	"ff2r_menu_abilities",
];
const LOAD = /^sm plugins load (?<plugin>\S+)/gmu;

// setup-addons.sh as it runs: with the part it sources for this mode.
const addons = read("server/setup-addons.sh").replace(
	'. "$G/server/setup-ff2.sh"',
	() => read("server/setup-ff2.sh")
);
const vsh = read("custom/hub/map-cfg/freakfortress/vsh_.cfg");
const loads = [...vsh.matchAll(LOAD)].map((m) => m.groups?.plugin ?? "");

/** The Freak Fortress include, still inside the optional block. */
const OPTIONAL_FF2 =
	/#undef REQUIRE_PLUGIN\n(?:(?!#define REQUIRE_PLUGIN).*\n)*#tryinclude <freak_fortress_2>/;

describe("FF2 Rewrite 1.3.319 (titantf/titan#626)", () => {
	test("the release and its three boss packs are pinned by sha256", () => {
		expect(addons).toContain(`u=${RELEASE}`);
		for (const [file, sha] of Object.entries(PINS)) {
			expect(addons).toContain(`$(pinned "$u/${file}" ${sha})`);
		}
	});

	test("no player weapon rebalance from the release: x10 stays the only one", () => {
		expect(addons).toContain(
			'"$p/data/freak_fortress_2/maps.cfg" "$G"/tf/addons/sourcemod/data/freak_fortress_2/{characters,loadout,modifiers}.cfg'
		);
		expect(addons).not.toMatch(WEAPON_CFG);
		// FF2 reads loadout.cfg on every map (#1122): this repo's has no loadout section, so no FF2 weapon changes
		const loadout = read(`${SM}/data/freak_fortress_2/loadout.cfg`)
			.split("\n")
			.filter((line) => line.trim() && !line.trim().startsWith("//"));
		expect(loadout).toEqual([]);
		expect(addons).toContain("configs/x10.{default,vshff2}.txt");
		// tf2x10 checks each file's first key: tf2x10_base_items, then the mod's own name
		expect(read(`${SM}/configs/x10.default.txt`)).toStartWith(
			'"tf2x10_base_items"'
		);
		expect(read(`${SM}/configs/x10.vshff2.txt`)).toStartWith('"vshff2"');
	});

	test("the difficulties and the weapons of Brutal Sniper do what their texts say (#4296)", () => {
		const modifiers = read(`${SM}/data/freak_fortress_2/modifiers.cfg`);
		// The menu shows the text as it is: a doubled percent sign stays doubled.
		expect(modifiers).toContain("+25% slower");
		expect(modifiers).not.toContain("%%");
		// The release looks for "nomana" in the boss file, never in the difficulty.
		expect(modifiers).not.toMatch(NO_MANA);
		expect(modifiers).toMatch(MANA_OFF);
		const boss = (name: string) =>
			read(`${SM}/configs/freak_fortress_2/${name}.cfg`);
		// "options" "2" is a teleport to the target you look at.
		for (const name of ["hhh_hale", "saxtonhale", "gentlespy"]) {
			expect(boss(name)).toContain(
				"Teleport: hold alt-fire, look at your target and let go."
			);
		}
		// One entry is never drawn, so a weapon that is there once can be the one that never comes.
		const melee = boss("brutal_sniper_hale").match(MULTI_MELEE)?.[1] ?? "";
		const weapons = [...melee.matchAll(NUMBERED)].map((m) => m[1] ?? "");
		expect(new Set(weapons).size).toBe(4);
		for (const weapon of weapons) {
			expect(weapons.filter((w) => w === weapon).length).toBeGreaterThan(1);
		}
	});
	test("Seeman has his Seeldier on every map, drawn from those who chose Seeman", () => {
		const list = read(`${SM}/data/freak_fortress_2/characters.cfg`);
		expect(list).toContain(
			'\t\t"seeldier"\n\t\t{\n\t\t\t"packload"\t"1"\n\t\t}\n'
		);
		const seeman = read(`${SM}/configs/freak_fortress_2/seeman.cfg`);
		expect(topValue(seeman, "companion")).toBe("seeldier");
		// FF2 counts the bosses of the list in sorted order.
		const place = ff2BossList(list).sort().indexOf("seeman");
		expect(Number(SPECIAL.exec(seeman)?.[1])).toBe(place);
	});

	test("the Gentle Spy's rage stuns after his teleport's 0.2 seconds of protection", () => {
		const cfg = read(`${SM}/configs/freak_fortress_2/gentlespy.cfg`);
		expect(cfg).toContain('"rage_instant_teleport"');
		const stun = STUN.exec(cfg)?.[1] ?? "";
		expect(Number(DELAY.exec(stun)?.[1])).toBeGreaterThan(0.25);
	});

	test("the Blitzkrieg has a level for every rank, so he never plays without one", () => {
		const cfg = read(`${SM}/configs/freak_fortress_2/blitzkrieg.cfg`);
		const levels = cfg.slice(cfg.indexOf('\n\t\t"difficulty"\n'));
		for (let level = 0; level <= 9; level += 1) {
			expect(levels).toContain(`\n\t\t\t"${level}"\n\t\t\t{\n`);
		}
	});

	test("the control point opens before a full round ends in a draw", () => {
		// ff2_game_capture_time is "n*15 + 60", and TF2 has 32 slots.
		expect(Number(ROUND_TIME.exec(vsh)?.[1])).toBeGreaterThanOrEqual(
			32 * 15 + 60 + 30
		);
	});

	test("titan's boss configs go in after the release's", () => {
		const release = addons.indexOf(
			'"$f"/*/addons/sourcemod/configs/freak_fortress_2/*.cfg'
		);
		const titan = addons.indexOf(
			'"$G"/tf/addons/sourcemod/configs/freak_fortress_2/*.cfg'
		);
		expect(release).toBeGreaterThan(0);
		expect(titan).toBeGreaterThan(release);
	});

	test("the boss list has every boss but Gray Mann on every map, each with a config (#4710)", () => {
		const list = read(`${SM}/data/freak_fortress_2/characters.cfg`);
		expect(ff2BossList(list).sort()).toEqual(
			[...TITAN_BOSSES, ...PACK_BOSSES].filter((boss) => boss !== OUT).sort()
		);
		expect(list).not.toMatch(LIMIT);
		// FF2 gives a boss without a value the name of the next one.
		expect(list).not.toMatch(EMPTY_BOSS);
		const configs = readdirSync(join(GAME, SM, "configs/freak_fortress_2"))
			.map((f) => f.replace(CFG_EXT, ""))
			.sort();
		expect(configs).toEqual([...TITAN_BOSSES, ...PACK_BOSSES].sort());
	});

	test("the three packs run on titan's health and rage curves, at their own ratio to the release's standard boss", () => {
		const standard = read(
			`${SM}/configs/freak_fortress_2/brutal_sniper_hale.cfg`
		);
		for (const [boss, upstream] of Object.entries(PACK_UPSTREAM)) {
			const cfg = read(`${SM}/configs/freak_fortress_2/${boss}.cfg`);
			expect(cfg).toStartWith("// titan.tf balance (titantf/titan#626)");
			for (const [key, old] of Object.entries(upstream)) {
				const titan = topValue(cfg, key);
				if (old === "-1") {
					expect(titan).toBe("-1");
					continue;
				}
				expect(cfg).toContain(`// titan, upstream "${old}"`);
				const times = TIMES[key] ?? 1;
				for (let n = 1; n <= 32; n += 1) {
					const want =
						(formula(topValue(standard, key), n) * formula(old, n)) /
						formula(STANDARD[key] ?? "", n);
					expect(formula(titan, n)).toBeCloseTo(want, 6);
					expect(formula(titan, n) / formula(old, n)).toBeWithin(
						0.5 * times,
						1.5 * times
					);
				}
			}
		}
	});

	test("titan's boss configs are the Rewrite format with titan's values", () => {
		for (const boss of TITAN_BOSSES) {
			const cfg = read(`${SM}/configs/freak_fortress_2/${boss}.cfg`);
			expect(cfg).toContain('"character"');
			expect(cfg).toMatch(REWRITE_ABILITIES);
			expect(cfg).not.toMatch(OLD_ABILITIES);
			expect(cfg).toContain("// titan");
			for (const [key, times] of Object.entries(TIMES)) {
				expect(topValue(cfg, key)).toEndWith(`*${times}`);
			}
		}
		const saxton = read(`${SM}/configs/freak_fortress_2/saxtonhale.cfg`);
		expect(saxton).toMatch(TEN_LIVES);
		expect(saxton).toContain('"titan_strike"');
	});

	test("no boss has slow motion: it turned achievements off for every player (#3580)", () => {
		const own = read("server/plugins/titan-ff2-abilities.sp");
		const code = own.replaceAll(LINE_COMMENT, "");
		expect(code).not.toContain("host_timescale");
		expect(code).not.toContain("sv_cheats");
		const users: string[] = [];
		for (const boss of [...TITAN_BOSSES, ...PACK_BOSSES]) {
			const cfg = read(`${SM}/configs/freak_fortress_2/${boss}.cfg`).replaceAll(
				LINE_COMMENT,
				""
			);
			// FF2's abilities go by the start of the name, so rage_matrix_attack_2 is one too
			expect(cfg).not.toMatch(SLOW_MOTION);
			for (const match of cfg.matchAll(OWN_ABILITY)) {
				const name = match.groups?.ability ?? "";
				expect(code).toContain(`StrEqual(ability, "${name}", false)`);
				users.push(`${boss} ${name}`);
			}
		}
		expect(users.sort()).toEqual([
			"epicscout titan_dodge",
			"ninjaspy titan_strike",
			"saxtonhale titan_strike",
		]);
		const name = "disabled/freakfortress/titan-ff2-abilities";
		expect(loads.indexOf(name)).toBeGreaterThan(
			loads.indexOf("disabled/freakfortress/freak_fortress_2")
		);
		expect(read("custom/hub/map-cfg/unload_gamemodes.cfg")).toContain(
			`sm plugins unload ${name}\n`
		);
		expect(addons).toContain("for x in vshbots_move titan-ff2-abilities; do");
	});

	test("the map config loads FF2, its abilities and the bots, and every map unloads them", () => {
		const unload = read("custom/hub/map-cfg/unload_gamemodes.cfg");
		const ff2 = loads.indexOf("disabled/freakfortress/freak_fortress_2");
		expect(loads.indexOf("disabled/tf_econ_data")).toBeLessThan(ff2);
		expect(loads.indexOf("disabled/tf2utils")).toBeLessThan(ff2);
		for (const plugin of FF2_PLUGINS) {
			const name = `disabled/freakfortress/${plugin}`;
			expect(loads.indexOf(name)).toBeGreaterThanOrEqual(ff2);
			expect(unload).toContain(`sm plugins unload ${name}\n`);
			expect(addons).toContain(
				'tf2_install "$p"/plugins/*.smx "$d/freakfortress/"'
			);
		}
		// It failed when an AFK boss left; titan-ff2-abilities does its work (#5304).
		expect(vsh).not.toContain("afkff2bossslayer");
		for (const plugin of ["vshbots_logic", "vshbots_move"]) {
			expect(loads.indexOf(`disabled/freakfortress/${plugin}`)).toBeGreaterThan(
				ff2
			);
		}
	});

	test("Valve's own VS Saxton Hale maps stay off FF2", () => {
		for (const map of ["vsh_maul", "vsh_outburst"]) {
			// The mode before it goes out first (#2361).
			expect(read(`custom/hub/map-cfg/vsh/${map}.cfg`).trim()).toBe(
				"exec sourcemod/map-cfg/unload_gamemodes.cfg\nexec sourcemod/map-cfg/vsh/officialvsh.cfg"
			);
		}
	});

	test("a Medic's revive against Blitzkrieg counts: setup corrects the release's plugin (#4540)", () => {
		const helper = read("server/dodgeball_maps.py");
		expect(helper).toContain('(b"m_hHealingTarget\\0", 29,');
		expect(helper).toContain("33, (EQ,), (NEQ,)),");
		const release = addons.indexOf(
			'tf2_install "$p"/plugins/*.smx "$d/freakfortress/"'
		);
		const fix = addons.indexOf(" freakfortress/ff2r_danmaku_abilities; do");
		expect(release).toBeGreaterThan(0);
		expect(fix).toBeGreaterThan(release);
	});

	test("Gray Mann's bomb returns without an error: setup corrects the release's plugin (#4750)", () => {
		expect(read("server/dodgeball_maps.py")).toContain(
			'(b"TLK_MVM_BOMB_DROPPED\\0", 61,'
		);
		const release = addons.indexOf(
			'tf2_install "$p"/plugins/*.smx "$d/freakfortress/"'
		);
		const fix = addons.indexOf(" freakfortress/ff2r_gray_abilities ");
		expect(release).toBeGreaterThan(0);
		expect(fix).toBeGreaterThan(release);
	});

	test("tf2items is the vendored build only: WarioWare no longer installs limetech's hg279", () => {
		expect(addons).not.toContain("builds.limetech.io");
		expect(addons).not.toContain("tf2items.ext");
	});

	test("vshbots_move finds vshbots_logic in a plugins/ subfolder and is built into both folders", () => {
		const move = read("server/plugins/vshbots_move.sp");
		expect(move).toContain("#pragma newdecls required");
		expect(move).not.toContain("FindPluginByFile");
		expect(move).toContain("GetPluginIterator()");
		expect(addons).toContain('"$G/server/plugins/$x.sp"');
		expect(addons).toContain('tf2_install "$f/$x.smx" "$d/freakfortress/"');
		expect(addons).toContain(
			'tf2_install "$f/vshbots_move.smx" "$d/deathrun/"'
		);
	});

	test("tf2x10 builds its FF2 code: the include gives the old natives FF2 Rewrite still registers", () => {
		const inc = read("server/plugins/include/freak_fortress_2.inc");
		expect(read("server/plugins/tf2x10.sp")).toMatch(OPTIONAL_FF2);
		expect(inc).toContain("#define _FF2_included");
		for (const native of [
			"FF2_IsFF2Enabled",
			"FF2_GetBossIndex",
			"FF2_GetBossTeam",
			"FF2_GetBossCharge",
			"FF2_SetBossCharge",
			"FF2_GetClientGlow",
			"FF2_SetClientGlow",
		]) {
			expect(inc).toContain(` ${native}(`);
		}
	});

	test("a Genuine weapon has the values of the normal one (#3534)", () => {
		const list = read(`${SM}/configs/x10.vshff2.txt`);
		const values = (id: string) =>
			new RegExp(`^\\t"${id}"[^\\n]*\\n\\t\\{([^}]*)\\}`, "mu")
				.exec(list)?.[1]
				?.replaceAll(LINE_COMMENT, "")
				.replaceAll(BLANKS, " ");
		// Huo Long Heater, Flying Guillotine, Neon Annihilator
		for (const [genuine, normal] of [
			["832", "811"],
			["833", "812"],
			["834", "813"],
		] as const) {
			expect(values(normal)).toContain('"');
			expect(values(genuine)).toBe(values(normal));
		}
	});

	test("a banner charges slower from hits, by the list's own number (#4710)", () => {
		const list = read(`${SM}/configs/x10.vshff2.txt`);
		// Buff Banner, Battalion's Backup, Concheror
		expect(list.match(BANNER)).toHaveLength(3);
		const plugin = read("server/plugins/tf2x10.sp");
		for (const call of [
			"\tBanner_MapStart();\n",
			"\tBanner_BeforeHit(client, attacker);\n",
			"\tBanner_AfterHit(client, attacker, damage);\n",
		]) {
			expect(plugin).toContain(call);
		}
		expect(read("server/plugins/tf2x10/banner.sp")).toContain(
			'"rage giving scale"'
		);
	});

	test("rifles, the Disciplinary Action and the Kunai do more to a boss (#6298)", () => {
		const plugin = read("server/plugins/tf2x10.sp");
		for (const call of [
			"\tBoss_MapStart();\n",
			"\tBoss_Reset(client);\n",
			"\tBoss_Run(client);\n",
			'\tHookEvent("player_hurt", Boss_OnHurt, EventHookMode_Post);\n',
		]) {
			expect(plugin).toContain(call);
		}
		// The rifles that give no outline have their own values in the list.
		const list = read(`${SM}/configs/x10.vshff2.txt`);
		const boss = read("server/plugins/tf2x10/boss.sp");
		for (const rifle of ["230", "526", "752", "30665"]) {
			expect(list).toContain(`\n\t"${rifle}"`);
			expect(boss).toContain(`index != ${rifle}`);
		}
		// Only a crit in the air is a market garden, and only the two players hear of it.
		expect(boss).toContain(
			'event.GetBool("crit") && TF2_IsPlayerInCondition(attacker, TFCond_BlastJumping)'
		);
		expect(boss.match(/EmitGameSoundToClient\(/g)).toHaveLength(2);
		expect(boss).not.toContain("ToAll(");
	});

	test("the FF2 gamedata is the release's", () => {
		const gamedata = read(`${SM}/gamedata/ff2.txt`);
		expect(gamedata).toContain('"Use_WaitingForPlayers"');
		expect(gamedata).not.toContain("CLagCompensationManager");
	});
});
