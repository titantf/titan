// Pets in the special round "Single Player" of Slender Fortress (#2965): the
// survivors do not see each other, so nobody is sent or hears a pet of the
// others. The rule is in tests/test-titan-slender.sp, and game/tests/pets-hats.sh
// asks the real plugin who is sent a pet. Here: nothing of a pet goes past it.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/server/plugins/pets_tf2");
const files = readdirSync(DIR).filter((file) => file.endsWith(".sp"));
const source = new Map(
	files.map((file) => [
		file,
		readFileSync(join(DIR, file), "utf8").replaceAll("\r\n", "\n"),
	])
);

/** The files with this text in them, with how often. */
function uses(text: string) {
	return Object.fromEntries(
		[...source]
			.map(([file, code]) => [file, code.split(text).length - 1] as const)
			.filter(([, count]) => count > 0)
	);
}

describe("the pets of players who are hidden from each other", () => {
	test("every sound of a pet goes to who may see it", () => {
		// A stray (#3610) has no owner to give away, and there is none in Slender Fortress.
		expect(uses("EmitAmbientSound(")).toEqual({
			"disguise.sp": 1,
			"stray-look.sp": 1,
		});
		expect(source.get("stray.sp")).toContain("!TitanSlender_IsRunning()");
		expect(uses("EmitSound(")).toEqual({ "disguise.sp": 1 });
		expect(uses("EmitSoundToAll(")).toEqual({});
		expect(source.get("disguise.sp")).toContain(
			"if (s_CopyType[client] == 0 && !Alone_On())"
		);
	});

	test("every puff and flash too", () => {
		expect(uses("TE_SendToAll")).toEqual({});
		expect(uses("TE_Send(")).toEqual({ "acts.sp": 1, "pet.sp": 1 });
		const puffs = [...source.values()]
			.flatMap((code) => [...code.matchAll(/\tParticleAt\((.*)\);/gu)])
			.map(([, args = ""]) => args.split(", ").at(-1));
		expect(puffs.length).toBeGreaterThan(2);
		expect(new Set(puffs)).toEqual(new Set(["client"]));
	});

	test("the pet and all that is on it have the hook", () => {
		expect(uses("LowPerf_Hook(client, ")).toEqual({
			"hats.sp": 1,
			"lowperf.sp": 1,
			"parts.sp": 1,
			"pet.sp": 2,
		});
		expect(source.get("lowperf.sp")).toContain(
			"s_Low[viewer] || Alone_Hides(s_PetOf[entity], viewer)"
		);
		expect(source.get("title.sp")).toContain("!Alone_Hides(owners[i], viewer)");
	});
});
