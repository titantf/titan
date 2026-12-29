"use client";

// The calls of the weapon kits (#1658, #1844): the weapons each kind works on,
// and using one up on a weapon.
import type { InventoryRow } from "@hype/contracts/inventory";
import {
	reinforcedDurability,
	type WeaponKitKind,
} from "@hype/contracts/weapon-kits";
import type { WeaponRepair, WeaponWear } from "@hype/contracts/weapon-wear";
import { useQuery } from "@tanstack/react-query";

import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { readOwnCopies } from "@/components/tool-items/use-owned-copies";
import { api } from "@/lib/api-client";

/** A custom weapon with the durability it has left. */
export type WearingWeapon = InventoryRow & { wear: WeaponWear };

/** What each kit does something for; none works on a broken weapon. */
const WORKS_ON: Record<WeaponKitKind, (wear: WeaponWear) => boolean> = {
	reinforce: ({ left, max }) => reinforcedDurability(left, max) !== null,
	repair: ({ left, max }) => left > 0 && left < max,
};

/** Can this kit be used on it? A present does not say what is inside. */
export const isKitWeapon = (
	kind: WeaponKitKind,
	row: InventoryRow
): row is WearingWeapon =>
	!row.wrap && row.wear ? WORKS_ON[kind](row.wear) : false;

export const useKitWeapons = (kind: WeaponKitKind, search: string) =>
	useQuery({
		queryFn: () =>
			readOwnCopies({ category: "Weapon", ...(search ? { search } : {}) }),
		queryKey: [...INVENTORY_KEY, "kit-weapons", search],
		select: (rows) =>
			rows.filter((row): row is WearingWeapon => isKitWeapon(kind, row)),
	});

/** The weapon as it is after a kit. */
export interface KitAnswer {
	item: InventoryRow;
	message: string;
}

export interface RepairAnswer extends KitAnswer {
	repair: WeaponRepair;
}

export interface ReinforceAnswer extends KitAnswer {
	reinforcement: { after: WeaponWear; before: WeaponWear };
}

interface KitIds {
	itemId: string;
	toolId: string;
}

const spendKit =
	<T extends KitAnswer>(action: "reinforce" | "repair") =>
	({ itemId, toolId }: KitIds, idempotencyKey: string) =>
		api.post<T>(
			`/api/inventory/items/${encodeURIComponent(itemId)}/${action}`,
			{ toolId },
			{ idempotencyKey }
		);

/** Use the Repair Kit `toolId` up on the weapon `itemId`. */
export const repairWeapon = spendKit<RepairAnswer>("repair");

/** Use the Reinforcement Kit `toolId` up on the weapon `itemId`. */
export const reinforceWeapon = spendKit<ReinforceAnswer>("reinforce");
