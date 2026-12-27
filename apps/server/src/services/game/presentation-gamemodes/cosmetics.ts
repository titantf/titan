// `cosmetics.set` (skins per class, body colour, respawn effect, the look
// of the pet; legacy
// titan/misc/{skin,body,respawn}.sp, §16 rows 1–12) and the public
// `cosmetics` snapshot section. Values are allow-listed against the legacy
// menus; Titan+ values (and `Random`) need an active Titan+, to pick them and
// to show them: the section leaves them out once it ended. Per-key
// last-write-wins against `GameCosmetics.updatedAt`.
import { GameCosmeticsModel } from "@hype/db";
import {
	COSMETIC_RANDOM,
	type CosmeticsSection,
	CosmeticsSectionSchema,
	type CosmeticsSetPayload,
	type LwwResult,
	PET_LOOKS,
	RESPAWN_EFFECTS_FREE,
	RESPAWN_EFFECTS_PLUS,
	SKIN_FOX_TAIL,
	SKIN_GOLDEN,
	SKIN_ICE,
	SKIN_MODELS_FREE,
	SKIN_MODELS_PLUS,
	SKIN_SILVER,
	TF_CLASSES,
} from "@hype/game-contract";

import { isPlusActive } from "../../core/badges";
import type { EventCtx } from "../core/registry";
import {
	actor,
	cosmeticsDoc,
	isNewest,
	type Player,
	plusActive,
	stampOf,
} from "./common";

const SKIN_FREE = new Set<string>(SKIN_MODELS_FREE);
/** Titan+ skins: the models, the statue skins (#1346, #1487, #1677) and the Fox Tail (#368). */
const SKIN_PLUS = new Set<string>([
	...SKIN_MODELS_PLUS,
	SKIN_GOLDEN,
	SKIN_ICE,
	SKIN_FOX_TAIL,
	SKIN_SILVER,
]);
const RESPAWN_FREE = new Set<string>(RESPAWN_EFFECTS_FREE);
const RESPAWN_PLUS = new Set<string>(RESPAWN_EFFECTS_PLUS);
const petLookModels = (plus: boolean) =>
	new Set(PET_LOOKS.filter((l) => l.plus === plus).map((l) => l.model));
const PET_LOOK_FREE = petLookModels(false);
const PET_LOOK_PLUS = petLookModels(true);

/** "" / free value → ok; Titan+ value or `Random` → needs Titan+; else invalid. */
async function checkValue(
	ctx: EventCtx,
	player: Player,
	value: string,
	free: Set<string>,
	plus: Set<string>
): Promise<void> {
	if (value === "" || free.has(value)) {
		return;
	}
	if (!(value === COSMETIC_RANDOM || plus.has(value))) {
		ctx.reject("INVALID_VALUE", `Unknown cosmetic ${value}`);
	}
	if (!(await plusActive(ctx, player.userId, ctx.occurredAt))) {
		ctx.reject("PLUS_REQUIRED", "This cosmetic requires Titan+");
	}
}

export async function applyCosmeticsSet(
	ctx: EventCtx,
	p: CosmeticsSetPayload
): Promise<LwwResult> {
	const player = actor(ctx);
	let key: string;
	let $set: Record<string, unknown>;
	switch (p.kind) {
		case "skin":
			await checkValue(ctx, player, p.value, SKIN_FREE, SKIN_PLUS);
			key = `skins.${p.class}`;
			$set = { [key]: p.value };
			break;
		case "respawnEffect":
			await checkValue(ctx, player, p.value, RESPAWN_FREE, RESPAWN_PLUS);
			key = "respawnEffect";
			$set = { respawnEffect: p.value };
			break;
		case "petLook":
			// A skin may be picked at random on every spawn, a pet keeps its look.
			if (p.value === COSMETIC_RANDOM) {
				ctx.reject("INVALID_VALUE", "A pet has one look");
			}
			await checkValue(ctx, player, p.value, PET_LOOK_FREE, PET_LOOK_PLUS);
			key = "petLook";
			$set = { petLook: p.value };
			break;
		default:
			key = "bodyColor";
			$set = { bodyColor: { b: p.b, g: p.g, r: p.r } };
			break;
	}
	const doc = await cosmeticsDoc(ctx, player);
	if (!isNewest(ctx, stampOf(doc.updatedAt, key))) {
		return { applied: false, key };
	}
	await GameCosmeticsModel.updateOne(
		{ steamId: player.steamId },
		{ $set: { ...$set, [`updatedAt.${key}`]: ctx.occurredAt } },
		{ session: ctx.session }
	);
	// The game reads the look on the Pet slot (items/pet-slot.ts).
	ctx.touch(player.steamId, p.kind === "petLook" ? "loadout" : "cosmetics");
	return { applied: true, key };
}

/* --------------------------------- section --------------------------------- */

const DEFAULT_COSMETICS: CosmeticsSection = {
	bodyColor: { b: 255, g: 255, r: 255 },
	respawnEffect: "",
	skins: Object.fromEntries(
		TF_CLASSES.map((c) => [c, ""])
	) as CosmeticsSection["skins"],
};

const clamp255 = (v: unknown) =>
	typeof v === "number" && Number.isFinite(v)
		? Math.min(255, Math.max(0, Math.round(v)))
		: 255;

const str = (v: unknown, max: number) =>
	typeof v === "string" ? v.slice(0, max) : "";

/**
 * The `cosmetics` section body (defaults when nothing is stored). Without an
 * active Titan+ a Titan+ skin or effect and `Random` are "": the pick stays
 * stored, so it is back with the next Titan+ (as in ../items/pet-slot.ts).
 */
export async function loadCosmetics(
	steamId: string,
	plusUntil: Date | null | undefined
): Promise<CosmeticsSection> {
	const doc = await GameCosmeticsModel.findOne(
		{ steamId },
		{ bodyColor: 1, respawnEffect: 1, skins: 1 }
	).lean<{
		bodyColor?: { b?: number; g?: number; r?: number };
		respawnEffect?: string;
		skins?: Record<string, unknown>;
	}>();
	if (!doc) {
		return DEFAULT_COSMETICS;
	}
	const plus = isPlusActive(plusUntil);
	const shown = (value: string, plusValues: Set<string>) =>
		plus || !(value === COSMETIC_RANDOM || plusValues.has(value)) ? value : "";
	return CosmeticsSectionSchema.parse({
		bodyColor: {
			b: clamp255(doc.bodyColor?.b),
			g: clamp255(doc.bodyColor?.g),
			r: clamp255(doc.bodyColor?.r),
		},
		respawnEffect: shown(str(doc.respawnEffect, 64), RESPAWN_PLUS),
		skins: Object.fromEntries(
			TF_CLASSES.map((c) => [c, shown(str(doc.skins?.[c], 128), SKIN_PLUS)])
		),
	});
}
