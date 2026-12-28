// The answers of /api/weapons* (#4586) as schemas, for the route docs. ./dex
// has the plain types; `WEAPON_DEX_SCHEMAS_MATCH_TYPES` fails the type check
// when the two differ.
import { z } from "zod";

import { itemStatSchema } from "../item-details";
import { ROBOT_CLASSES, WEAPON_SLOTS } from "../mvm/robot-loadout";
import { RANDOM_WEAPON_TIERS } from "../random-weapons";
import {
	WEAPON_MVM_MODES,
	WEAPON_NO_DROPS,
	WEAPON_SOURCES,
	WEAPON_USES,
	type WeaponDexCarriedResponse,
	type WeaponDexFoundResponse,
	type WeaponDexMineResponse,
	type WeaponDexMissionsResponse,
	type WeaponDexPage,
	type WeaponDexResponse,
	type WeaponDexRobotsResponse,
	type WeaponRobotsResponse,
} from "./dex";

const tier = z.enum(RANDOM_WEAPON_TIERS);
const cls = z.enum(ROBOT_CLASSES);
const stats = z.array(itemStatSchema);
const tiers = z.array(z.object({ chancePct: z.number(), tier }));

const cardSchema = z.object({
	id: z.number(),
	name: z.string(),
	obtainable: z.boolean(),
	places: z.array(z.object({ cls, slot: z.enum(WEAPON_SLOTS) })),
	robots: z
		.object({
			custom: z.number(),
			maps: z.number(),
			missions: z.number(),
			robots: z.number(),
		})
		.nullable(),
	slug: z.string(),
	sources: z.array(z.enum(WEAPON_SOURCES)),
	tiers: z.array(tier),
});

export const weaponDexResponseSchema = z.object({
	weapons: z.array(cardSchema),
});

export const weaponDexMissionsResponseSchema = z.object({
	maps: z.array(z.object({ id: z.string(), title: z.string() })),
	missions: z.array(
		z.object({ id: z.string(), map: z.string(), name: z.string() })
	),
});

export const weaponDexRobotsResponseSchema = z.object({
	names: z.array(z.string()),
});

export const weaponDexIdsResponseSchema = z.object({
	ids: z.array(z.number()),
});

export const weaponDexPageSchema = cardSchema.extend({
	chests: z.array(
		z.object({
			chancePct: z.number(),
			href: z.string(),
			name: z.string(),
			picture: z.string().nullable(),
			quality: z.string(),
			tiers,
		})
	),
	find: z
		.object({
			chancePct: z.number(),
			everySeconds: z.number(),
			perDay: z.number(),
			tiers,
		})
		.nullable(),
	forSale: z.array(
		z.object({
			itemId: z.string(),
			listed: z.number(),
			lowest: z.number(),
			name: z.string(),
			rarity: z.string(),
		})
	),
	mvm: z.array(
		z.object({
			chancePct: z.number(),
			giantChancePct: z.number(),
			mode: z.enum(WEAPON_MVM_MODES),
			tiers,
		})
	),
	random: z
		.object({
			badChancePct: z.number(),
			stats: z.array(
				z.object({
					good: z.boolean(),
					key: z.string(),
					special: z.boolean(),
					text: z.string(),
				})
			),
			tiers: z.array(
				z.object({
					goodStats: z.object({ max: z.number(), min: z.number() }),
					robots: z.array(z.string()),
					tier,
				})
			),
		})
		.nullable(),
	stats,
});

export const weaponRobotsResponseSchema = z.object({
	page: z.number(),
	pages: z.number(),
	robots: z.array(
		z.object({
			chancePct: z.number().nullable(),
			cls,
			giant: z.boolean(),
			map: z.object({
				id: z.string(),
				name: z.string().nullable(),
				title: z.string(),
			}),
			mission: z.object({ id: z.string(), name: z.string() }),
			name: z.string(),
			noDrop: z.enum(WEAPON_NO_DROPS).nullable(),
			stats,
			title: z.string().nullable(),
			use: z.enum(WEAPON_USES),
			waves: z.string(),
		})
	),
	total: z.number(),
});

export const weaponDexMineResponseSchema = z.object({
	total: z.number(),
	weapons: z.array(
		z.object({
			id: z.string(),
			image: z.string().nullable(),
			rarity: z.string(),
			serial: z.number().nullable(),
			tier: tier.nullable(),
			title: z.string(),
		})
	),
});

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/** Compile-time proof that every schema has exactly the fields of its type. */
export const WEAPON_DEX_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof weaponDexResponseSchema>, WeaponDexResponse>,
	Same<
		z.infer<typeof weaponDexMissionsResponseSchema>,
		WeaponDexMissionsResponse
	>,
	Same<z.infer<typeof weaponDexRobotsResponseSchema>, WeaponDexRobotsResponse>,
	Same<z.infer<typeof weaponDexIdsResponseSchema>, WeaponDexCarriedResponse>,
	Same<z.infer<typeof weaponDexIdsResponseSchema>, WeaponDexFoundResponse>,
	Same<z.infer<typeof weaponDexPageSchema>, WeaponDexPage>,
	Same<z.infer<typeof weaponRobotsResponseSchema>, WeaponRobotsResponse>,
	Same<z.infer<typeof weaponDexMineResponseSchema>, WeaponDexMineResponse>,
] = [true, true, true, true, true, true, true, true];
