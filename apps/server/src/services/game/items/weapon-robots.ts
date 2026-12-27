// The robot of the Mythic and Exotic weapons with random stats that players had
// before #2929: each gets one, drawn once as for a new weapon. Only
// `weapon.robot` is written; the stats, name, wear and owner stay. Run by
// scripts/backfill-weapon-robots.ts; safe to run again.
import {
	BankItemModel,
	BirthdayGiftModel,
	InventoryItemModel,
	MarketListingModel,
	SecretSantaParcelModel,
} from "@hype/db";
import type { KeptWeapon, KeptWeaponRobot } from "@hype/game-contract";

import { giveCopyRobots } from "../../inventory/item-gateway-adopt";
import { drawRobot } from "../../inventory/random-weapons/robots";
import { invalidateItemCaches } from "../../inventory/staff-items/audit";
import type { ObjectId } from "../core/types";

/** Where a player's weapon can be: with them, held for them, listed, or in a wrapped present. */
export type WeaponPlace =
	| "bank"
	| "birthday gift"
	| "inventory"
	| "market"
	| "secret santa";

type StoredWeapon = KeptWeapon & { robot?: KeptWeaponRobot | null };

export interface TieredWeapon {
	/** Its place in the present, when it is in one. */
	at?: number;
	id: ObjectId;
	place: WeaponPlace;
	weapon: StoredWeapon;
}

const SOURCES = ["find", "chest"] as const;
const TIERS = ["mythic", "exotic"] as const;

const isTiered = (weapon?: StoredWeapon | null): weapon is StoredWeapon =>
	SOURCES.some((source) => source === weapon?.source) &&
	TIERS.some((tier) => tier === weapon?.tier);

/** The filter for such a weapon under `path`. */
const tiered = (path: string) => ({
	[`${path}.source`]: { $in: [...SOURCES] },
	[`${path}.tier`]: { $in: [...TIERS] },
});

interface CopyRow {
	_id: ObjectId;
	weapon: StoredWeapon;
}

interface PresentRow {
	_id: ObjectId;
	items: { weapon?: StoredWeapon | null }[];
}

const ofCopies = (place: WeaponPlace, rows: readonly CopyRow[]) =>
	rows.map(({ _id, weapon }): TieredWeapon => ({ id: _id, place, weapon }));

const ofPresents = (place: WeaponPlace, rows: readonly PresentRow[]) =>
	rows.flatMap(({ _id, items }) =>
		items.flatMap(({ weapon }, at): TieredWeapon[] =>
			isTiered(weapon) ? [{ at, id: _id, place, weapon }] : []
		)
	);

/** Every Mythic and Exotic weapon with random stats that a player has. */
export async function tieredWeapons(): Promise<TieredWeapon[]> {
	const copy = { weapon: 1 };
	const wrapped = {
		items: { $elemMatch: tiered("weapon") },
		state: "wrapped" as const,
	};
	const [held, banked, listed, gifts, parcels] = await Promise.all([
		InventoryItemModel.find(tiered("weapon"), copy).lean<CopyRow[]>(),
		BankItemModel.find({ ...tiered("weapon"), deleted: false }, copy).lean<
			CopyRow[]
		>(),
		MarketListingModel.find(
			{ ...tiered("snapshot.weapon"), status: "active" },
			{ "snapshot.weapon": 1 }
		).lean<{ _id: ObjectId; snapshot: { weapon: StoredWeapon } }[]>(),
		BirthdayGiftModel.find(wrapped, { items: 1 }).lean<PresentRow[]>(),
		SecretSantaParcelModel.find(wrapped, { items: 1 }).lean<PresentRow[]>(),
	]);
	return [
		...ofCopies("inventory", held),
		...ofCopies("bank", banked),
		...ofCopies(
			"market",
			listed.map(({ _id, snapshot }) => ({ _id, weapon: snapshot.weapon }))
		),
		...ofPresents("birthday gift", gifts),
		...ofPresents("secret santa", parcels),
	];
}

/** The rows of `weapons` that still have no robot. */
export const withoutRobot = (weapons: readonly TieredWeapon[]) =>
	weapons.filter(({ weapon }) => !weapon.robot);

/** Sets the robot at `path` of a row, unless it has one by now or the weapon is gone. */
const setRobot = (id: ObjectId, path: string, robot: KeptWeaponRobot) => ({
	updateOne: {
		filter: {
			_id: id,
			...tiered(path),
			[`${path}.robot`]: { $exists: false },
		},
		// Not an edit by the player: `updatedAt` stays.
		timestamps: false,
		update: { $set: { [`${path}.robot`]: robot } },
	},
});

/** Gives each of `weapons` its robot: how many got one. One that has a robot keeps it. */
export async function giveWeaponRobots(
	weapons: readonly TieredWeapon[]
): Promise<number> {
	const drawn = weapons.flatMap(({ at, id, place, weapon }) => {
		const robot = drawRobot(weapon, weapon.tier ?? "base");
		return robot ? [{ at, id, place, robot }] : [];
	});
	const drawnAt = (place: WeaponPlace) =>
		drawn.filter((row) => row.place === place);
	const presents = (place: WeaponPlace) =>
		drawnAt(place).map((row) =>
			setRobot(row.id, `items.${row.at}.weapon`, row.robot)
		);
	const results = await Promise.all([
		giveCopyRobots([...drawnAt("inventory"), ...drawnAt("bank")]),
		MarketListingModel.bulkWrite(
			drawnAt("market").map((row) => {
				const { updateOne } = setRobot(row.id, "snapshot.weapon", row.robot);
				const filter = { ...updateOne.filter, status: "active" as const };
				return { updateOne: { ...updateOne, filter } };
			})
		),
		BirthdayGiftModel.bulkWrite(presents("birthday gift")),
		SecretSantaParcelModel.bulkWrite(presents("secret santa")),
	]);
	const given = results.reduce<number>(
		(sum, result) =>
			sum + (typeof result === "number" ? result : result.modifiedCount),
		0
	);
	if (given > 0) {
		invalidateItemCaches();
	}
	return given;
}
