// pets_tf2 (#3610): stray pets on the map. stray-pure.sp has only numbers in it, so this file runs the real plugin
// code as JavaScript: from where a stray can be fed, and the seconds of play that the website is told. The pins below
// keep what must not happen: a stray that blocks players, one in Slender Fortress, or food that is asked for twice.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");
const pets = (file: string) => read(`game/server/plugins/pets_tf2/${file}.sp`);

const STRAY = pets("stray");
const LOOK = pets("stray-look");
const MENU = pets("stray-menu");

type Place = [number, number, number];

interface Pure {
	STRAY_CLOSE: number;
	STRAY_REACH: number;
	STRAY_SECONDS_MAX: number;
	STRAY_UP: number;
	STRAY_WIDE: number;
	Stray_Near: (feet: Place, at: Place, far: number) => boolean;
	Stray_Reaches: (feet: Place, yaw: number, at: Place, wide: number) => boolean;
	Stray_Seconds: (seconds: number, more: number) => number;
	Stray_Wide: (reach: number) => number;
}

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;
const DEFINE = /^#define (\w+)\s+(\S+)\s*$/gm;
const HEAD = /^stock \w+ (\w+)\((.*)\)$/gm;
const PARAM_TYPE = /(?:const )?(?:float|int|bool) (\w+)(?:\[\d\])?/g;
const LOCAL = /\b(?:float|int|bool) (?=\w+ =)/g;
const MATH = `const SquareRoot = Math.sqrt, FloatAbs = Math.abs, Cosine = Math.cos,
	Sine = Math.sin;`;

/** The SourcePawn file as JavaScript: only its declarations are written another way (pets-pure.ts). */
function load(): Pure {
	const names: string[] = [];
	const code = pets("stray-pure")
		.replace(COMMENT, "")
		.replace(DEFINE, (_, name: string, value: string) => {
			names.push(name);
			return `const ${name} = ${value};`;
		})
		.replace(HEAD, (_, name: string, params: string) => {
			names.push(name);
			return `function ${name}(${params.replace(PARAM_TYPE, "$1")})`;
		})
		.replace(LOCAL, "let ");
	return new Function(`${MATH}\n${code}\nreturn { ${names.join(", ")} };`)();
}

const pure = load();
const HERE: Place = [0, 0, 0];

/** The body of a SourcePawn function, from its signature to the closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(`\n${signature}\n{`);
	if (start === -1) {
		throw new Error(`${signature} not found`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};

describe("from where a stray can be fed", () => {
	test("near it and looking at it", () => {
		expect(pure.Stray_Reaches(HERE, 0, [100, 0, 0], 0)).toBe(true);
		expect(pure.Stray_Reaches(HERE, 90, [0, 100, 0], 0)).toBe(true);
		expect(pure.Stray_Reaches(HERE, 45, [100, 0, 0], 0)).toBe(true);
	});

	test("not with the back to it, unless they stand on it", () => {
		expect(pure.Stray_Reaches(HERE, 180, [100, 0, 0], 0)).toBe(false);
		expect(pure.Stray_Reaches(HERE, 90, [100, 0, 0], 0)).toBe(false);
		expect(pure.Stray_Reaches(HERE, 180, [pure.STRAY_CLOSE - 1, 0, 0], 0)).toBe(
			true
		);
		expect(pure.Stray_Reaches(HERE, 180, HERE, 0)).toBe(true);
	});

	test("not from far away or another floor", () => {
		const far = pure.STRAY_REACH + 1;
		expect(pure.Stray_Reaches(HERE, 0, [far, 0, 0], 0)).toBe(false);
		expect(pure.Stray_Reaches(HERE, 0, [100, 0, pure.STRAY_UP + 1], 0)).toBe(
			false
		);
	});

	test("a big one from a bit further, with a limit", () => {
		expect(pure.Stray_Wide(20)).toBe(20);
		expect(pure.Stray_Wide(500)).toBe(pure.STRAY_WIDE);
		expect(pure.Stray_Reaches(HERE, 0, [pure.STRAY_REACH + 15, 0, 0], 20)).toBe(
			true
		);
	});
});

describe("the seconds of play", () => {
	test("add up, and a very long wait does not count whole", () => {
		expect(pure.Stray_Seconds(10, 25)).toBe(35);
		expect(pure.Stray_Seconds(pure.STRAY_SECONDS_MAX, 60)).toBe(
			pure.STRAY_SECONDS_MAX
		);
	});

	test("are those of players on a team who are not AFK", () => {
		const tick = body(STRAY, "public Action Timer_StrayTick(Handle timer)");
		expect(tick).toContain("GetClientTeam(i) >= 2 && !TitanAfk_Is(i)");
		expect(tick).toContain("IsFakeClient(i)");
	});
});

describe("a stray on the map", () => {
	test("is a pet without collision, made by NewPet", () => {
		expect(body(LOOK, "bool Stray_Put()")).toContain(
			'NewPet(type, "prop_dynamic_override", g_Stray.at)'
		);
		expect(
			body(
				pets("pet"),
				"int NewPet(int type, const char[] classname, const float pos[3])"
			)
		).toContain('DispatchKeyValue(pet, "solid", "0")');
	});

	test("is never asked for in Slender Fortress", () => {
		expect(body(STRAY, "static bool Stray_Allowed()")).toContain(
			"Title_Allowed() && !TitanSlender_IsRunning()"
		);
		expect(
			body(STRAY, "public Action Timer_StrayTick(Handle timer)")
		).toContain("!Stray_Allowed()");
	});

	test("stays off the track of the payload", () => {
		const spot = body(STRAY, "static bool Stray_Spot()");
		expect(spot).toContain("TitanTrack_Read();");
		expect(spot).toContain("if (TitanTrack_Near(spots[i]))");
	});

	test("goes while edicts are low", () => {
		expect(body(LOOK, "void StrayLook_Keep()")).toContain("PetsMustGo()");
	});
});

describe("a meal for a stray", () => {
	test("is one event at a time, that never waits for a website that is away", () => {
		expect(MENU.match(/TitanAPI_EmitWithCallback\(/g)).toHaveLength(1);
		const feed = body(
			MENU,
			"static void StrayMenu_Feed(int client, const char[] food)"
		);
		expect(feed).toContain("TitanEmit_Immediate | TitanEmit_FailIfOffline");
		expect(feed).toContain("< FOOD_WAIT");
	});

	test("shows the favourite first, by its key in pets.cfg", () => {
		expect(pets("config")).toContain('kv.GetString("favourite_food"');
		const list = body(
			MENU,
			"public void StrayMenu_OnList(int httpStatus, JSON body, const char[] error, any data)"
		);
		expect(list.indexOf("foods, true")).toBeLessThan(
			list.indexOf("foods, false")
		);
	});
});
