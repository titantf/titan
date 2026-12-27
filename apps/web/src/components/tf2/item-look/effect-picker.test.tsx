import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { UNUSUAL_EFFECTS } from "@hype/contracts/unusual-effect-list";
import { renderToStaticMarkup } from "react-dom/server";

import { LOST_EFFECTS } from "@/components/commerce/plus-lost-effects";
import { RESPAWN_EFFECTS } from "@/components/commerce/plus-respawn-effects";
import { unusualStill } from "@/components/flair/unusual-art";
import { EffectPicker } from "./effect-picker";
import { matches } from "./look-select";

const PUBLIC = join(import.meta.dir, "../../../../public");

const picker = (value: number | undefined) =>
	renderToStaticMarkup(
		<EffectPicker
			id="effect"
			none="No effect"
			onPick={() => undefined}
			options={[
				{ id: 13, name: "Burning Flames" },
				{ id: 34, name: "Bubbling" },
			]}
			placeholder="No effect"
			value={value}
		/>
	);

describe("the dropdown of Unusual effects (#2008)", () => {
	test("the button shows the picked effect: its picture, then its name", () => {
		const html = picker(34);
		const picture = html.indexOf('src="/art/unusual/34.webp"');
		expect(picture).toBeGreaterThan(-1);
		expect(html.indexOf("Bubbling")).toBeGreaterThan(picture);
	});

	test("nothing picked, or an effect it does not know, shows no picture", () => {
		for (const value of [undefined, 9999]) {
			const html = picker(value);
			expect(html).toContain("No effect");
			expect(html).not.toContain("<img");
		}
	});

	// A new one after a TF2 update: item-art.yml with `unusuals` draws it.
	test("every effect of every list has a picture", () => {
		const ids = new Set([
			...UNUSUAL_EFFECTS.map(({ id }) => id),
			...[...LOST_EFFECTS, ...RESPAWN_EFFECTS].map(([id]) => id),
		]);
		const without = [...ids].filter(
			(id) => !existsSync(join(PUBLIC, unusualStill(id)))
		);
		expect(without).toEqual([]);
	});

	test("a name with an accent is found without it, and reads right", () => {
		const names = LOST_EFFECTS.map(([, name]) => name);
		const found = (typed: string) =>
			names.filter((name) => matches("", typed, [name]) === 1);
		expect(found("uber")).toEqual(["Über Blaze (BLU)", "Über Blaze (RED)"]);
		expect(found("ÜBER red")).toEqual(["Über Blaze (RED)"]);
		expect(names.filter((name) => name.includes("Ã"))).toEqual([]);
	});
});
