// Every weapon of a balance list with its live stats, for the overview below
// the votes (#1785). Server only: the stat words need the whole attribute
// catalogue.
import { balanceWeapons } from "@hype/contracts/balance/changes";
import type { BalanceListId } from "@hype/contracts/balance/lists";
import { statLines } from "@hype/contracts/balance/stat-words";
import type { BalanceLive } from "@hype/contracts/balance/suggestions";
import type { ItemStat } from "@hype/contracts/item-details";

import classes from "./weapon-classes.json";

const FITS: Readonly<Record<string, readonly string[]>> = classes;

/** Another version of the same weapon, with votes of its own. */
export interface OverviewVersion {
	id: string;
	name: string;
	open: readonly string[];
	voted: boolean;
}

export interface OverviewWeapon {
	/** The classes and slots it is for: "engineer primary". */
	fits: readonly string[];
	id: string;
	name: string;
	/** The ids of its open votes. */
	open: string[];
	/** What the search looks at besides the name and the stats. */
	search: string;
	/** What it does now, in TF2's words. */
	stats: ItemStat[];
	/** Its Strange version, when that does the same (#1870). */
	versions?: readonly OverviewVersion[];
	/** Whether its live stats come from a vote. */
	voted: boolean;
}

/** The classes and slots a weapon is for. */
export const weaponFits = (id: string): readonly string[] => FITS[id] ?? [];

/** `open` and `voted` can be missing while an older server still answers. */
export function balanceOverview(
	list: BalanceListId,
	{
		changes,
		open = [],
		voted = [],
	}: Pick<BalanceLive, "changes"> & Partial<Pick<BalanceLive, "open" | "voted">>
): OverviewWeapon[] {
	const byVote = new Set(voted);
	return balanceWeapons(list, changes).map(
		({ attributes, id, keys, name }) => ({
			fits: weaponFits(id),
			id,
			name,
			open: open.filter(({ weapon }) => weapon === id).map((vote) => vote.id),
			search: [...keys, ...attributes.map((row) => row.name)].join(" "),
			stats: statLines(attributes),
			voted: byVote.has(id),
		})
	);
}

const STRANGE = "Strange ";

const statsKey = ({ stats }: OverviewWeapon) =>
	stats.map(({ text }) => text).join("\n");

/** "Strange Shotgun" is for every "Shotgun (Engineer)" too. */
const isVersionOf = (strange: string, name: string) => {
	const plain = strange.slice(STRANGE.length);
	return name === plain || name.startsWith(`${plain} (`);
};

/**
 * One entry for a weapon and its Strange version while both do the same
 * (#1870). One with other stats keeps its own entry.
 */
export function joinVersions(
	weapons: readonly OverviewWeapon[]
): OverviewWeapon[] {
	const strange = weapons.filter(({ name }) => name.startsWith(STRANGE));
	const joined = new Set<string>();
	const rows = weapons.map((weapon) => {
		if (weapon.name.startsWith(STRANGE)) {
			return weapon;
		}
		const versions = strange.filter(
			(other) =>
				isVersionOf(other.name, weapon.name) &&
				statsKey(other) === statsKey(weapon)
		);
		if (versions.length === 0) {
			return weapon;
		}
		for (const { id } of versions) {
			joined.add(id);
		}
		return {
			...weapon,
			search: [
				weapon.search,
				...versions.flatMap(({ name, search }) => [name, search]),
			].join(" "),
			versions: versions.map(({ id, name, open, voted }) => ({
				id,
				name,
				open,
				voted,
			})),
		};
	});
	return rows.filter(({ id }) => !joined.has(id));
}

/** The other versions of a weapon, and whether each does the same now. */
export function otherVersions(
	weapons: readonly OverviewWeapon[],
	id: string
): (OverviewVersion & { same: boolean })[] {
	const weapon = weapons.find((one) => one.id === id);
	if (!weapon) {
		return [];
	}
	const isOther = weapon.name.startsWith(STRANGE)
		? ({ name }: OverviewWeapon) => isVersionOf(weapon.name, name)
		: ({ name }: OverviewWeapon) =>
				name.startsWith(STRANGE) && isVersionOf(name, weapon.name);
	return weapons.filter(isOther).map((other) => ({
		id: other.id,
		name: other.name,
		open: other.open,
		same: statsKey(other) === statsKey(weapon),
		voted: other.voted,
	}));
}
