// The weapon tables of the docs page "Freak Fortress x10 weapons", made from
// the list the servers use (packages/contracts/src/balance/base/ff2.json) and
// in the words of the Balance Workshop (apps/web/src/lib/balance).
//
// `bun run balance:base` writes them after the lists; ./balance-docs.test.ts
// fails when a list or its words changed and the page did not. It is not part
// of docs-gen.ts: the pre-push check runs that without apps/web.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
	balanceOverview,
	joinVersions,
	type OverviewWeapon,
} from "../../apps/web/src/lib/balance/overview";

const ROOT = join(import.meta.dir, "..", "..");
export const PAGE = join(
	ROOT,
	"apps/fumadocs/content/docs/servers/ff2-x10.mdx"
);
export const START =
	"{/* generated:ff2-weapons:start: bun run balance:base (scripts/game/balance-docs.ts); do not edit by hand */}";
export const END = "{/* generated:ff2-weapons:end */}";

const CLASSES = [
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;
const SLOTS = ["Primary", "Secondary", "Melee", "Other"] as const;

/** Every weapon that can be equipped has it on, so it tells nobody anything. */
const HIDDEN = new Set(["Lets you inspect this weapon"]);
const SPECIAL = /[\\{}<>|*_`]/g;

/** Text as it is, in a table cell of an MDX page. */
const cell = (text: string) => text.replace(SPECIAL, "\\$&");

/** "+50% damage bonus; No fall damage. **Downsides:** Deals no damage". */
export function changesOf({ stats }: Pick<OverviewWeapon, "stats">): string {
	const shown = stats.filter(({ text }) => !HIDDEN.has(text));
	const words = (isBad: boolean) =>
		shown
			.filter(({ tone }) => (tone === "bad") === isBad)
			.map(({ text }) => cell(text))
			.join("; ");
	const good = words(false);
	const bad = words(true);
	if (!bad) {
		return good || "No changes";
	}
	return `${good ? `${good}. ` : ""}**Downsides:** ${bad}`;
}

/** A shotgun is a primary for the Engineer and a secondary for others: its ammo follows the slot (#4028). */
const changesIn = (weapon: OverviewWeapon, slot: string) => {
	const changes = changesOf(weapon);
	return slot === "Primary" &&
		weapon.fits.some((fit) => fit.endsWith(" secondary"))
		? changes.replace("max secondary ammo", "max primary ammo")
		: changes;
};

/** The tables, one a class: its weapons by slot, then by name. */
export function weaponTables(weapons: readonly OverviewWeapon[]): string {
	return CLASSES.map((name) => {
		const rows = SLOTS.flatMap((slot) =>
			weapons
				.filter(({ fits }) => fits.includes(`${name} ${slot}`.toLowerCase()))
				.sort((a, b) => a.name.localeCompare(b.name, "en"))
				.map(
					(weapon) =>
						`| ${cell(weapon.name)} | ${slot} | ${changesIn(weapon, slot)} |`
				)
		);
		return [
			`## ${name}`,
			"",
			"| Weapon | Slot | Changes |",
			"| --- | --- | --- |",
			...rows,
		].join("\n");
	}).join("\n\n");
}

/** Every weapon of the list as it is in the repo. */
export const listedWeapons = (): OverviewWeapon[] =>
	joinVersions(balanceOverview("ff2", { changes: [] }));

/** What the page must hold: its own text, with the tables between the marks. */
export function docsPage(page: string): string {
	const from = page.indexOf(START);
	const to = page.indexOf(END);
	if (from === -1 || to < from) {
		throw new Error(`${PAGE} has lost its generated:ff2-weapons marks`);
	}
	return [
		page.slice(0, from) + START,
		weaponTables(listedWeapons()),
		page.slice(to),
	].join("\n\n");
}

export const writeDocsPage = () =>
	writeFileSync(PAGE, docsPage(readFileSync(PAGE, "utf8")));
