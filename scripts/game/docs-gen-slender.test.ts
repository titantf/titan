// The boss pack table of the Game modes page (titantf/titan#2740). That the page has today's table is checked with the
// other generated docs in docs-gen.test.ts; this is how the table reads the profiles.
import { describe, expect, test } from "bun:test";

import {
	bossPacks,
	keyValues,
	namesThatCome,
	renderBossNames,
} from "./docs-gen-slender";

const boss = (source: string) => {
	const [id, block] = [...keyValues(source)][0] ?? [];
	if (typeof id !== "string" || !(block instanceof Map)) {
		throw new Error("not a boss");
	}
	return [id, block] as const;
};

describe("the Slender Fortress boss packs in the docs (#2740)", () => {
	test("a boss that is never picked is named only when another one brings it", () => {
		const leader = boss(
			'"Tank"\n{\n\t"name" "Tank"\n\t"companions"\n\t{ "1" { "bosses" { "1" "WITCH" } } }\n}'
		);
		const helper = boss(
			'"witch"\n{\n\t"name" "Witch"\n\t"enable_random_selection" "0"\n}'
		);
		const alone = boss(
			'"ghost" { "name" "Ghost" "enable_random_selection" "0" }'
		);
		expect(namesThatCome(new Map([leader, helper, alone]))).toEqual([
			"Tank",
			"Witch",
		]);
		expect(namesThatCome(new Map([helper, alone]))).toEqual([]);
	});

	test("comments do not count, and the first of two equal keys does", () => {
		const [, block] = boss(
			'// "off" { }\n"a"\n{\n\t//"name" "Old"\n\t"name" "New" // "Old"\n\t"name" "Later"\n}'
		);
		expect(block.get("name")).toBe("New");
		expect(keyValues('// "koishi"\n// {\n// }').size).toBe(0);
	});

	test("every pack of the vote has bosses, all with a name", () => {
		const { always, voted } = bossPacks();
		expect(always).toContain("Slender Man");
		expect(voted.length).toBeGreaterThan(30);
		expect(
			voted.filter(
				({ bosses, name }) =>
					!(name && bosses.length > 0 && bosses.every(Boolean))
			)
		).toEqual([]);
	});

	test("the packs of single maps are listed too, and the site search knows every name (#2919)", () => {
		const { own } = bossPacks();
		const fnaf = own.find(({ name }) => name === "FNAF");
		expect(fnaf?.bosses).toContain("Foxy the Fox");
		const names = renderBossNames();
		for (const name of ["Slender Man", "Foxy the Fox", "Paranoia"]) {
			expect(names).toContain(`\t"${name} | `);
		}
	});

	test("a pack that no map of the cycle loads is left out (#4646)", () => {
		const { own } = bossPacks();
		expect(own.map(({ name }) => name)).not.toContain("Kart");
		expect(renderBossNames()).not.toContain("Kart");
	});
});
