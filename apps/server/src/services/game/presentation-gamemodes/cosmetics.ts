// `cosmetics.set` (skins per class, body colour, respawn effect; legacy
// titan/misc/{skin,body,respawn}.sp, §16 rows 1–12) and the public
// `cosmetics` snapshot section. Values are allow-listed against the legacy
// menus; Titan+ values (and `Random`) need an active Titan+. Per-key
// last-write-wins against `GameCosmetics.updatedAt`.
import { GameCosmeticsModel } from "@hype/db";
import {
	COSMETIC_RANDOM,
	type CosmeticsSection,
	CosmeticsSectionSchema,
	type CosmeticsSetPayload,
	type LwwResult,
	RESPAWN_EFFECTS_FREE,
	RESPAWN_EFFECTS_PLUS,
	SKIN_GOLDEN,
	SKIN_ICE,
	SKIN_MODELS_FREE,
	SKIN_MODELS_PLUS,
	TF_CLASSES,
} from "@hype/game-contract";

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
/** Titan+ skins: the models and the statue skins, Golden and Ice (#1346, #1487). */
const SKIN_PLUS = new Set<string>([...SKIN_MODELS_PLUS, SKIN_GOLDEN, SKIN_ICE]);
const RESPAWN_FREE = new Set<string>(RESPAWN_EFFECTS_FREE);
const RESPAWN_PLUS = new Set<string>(RESPAWN_EFFECTS_PLUS);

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
	ctx.touch(player.steamId, "cosmetics");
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

/** Deterministic `cosmetics` section body (defaults when nothing is stored). */
export async function loadCosmetics(
	steamId: string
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
	return CosmeticsSectionSchema.parse({
		bodyColor: {
			b: clamp255(doc.bodyColor?.b),
			g: clamp255(doc.bodyColor?.g),
			r: clamp255(doc.bodyColor?.r),
		},
		respawnEffect: str(doc.respawnEffect, 64),
		skins: Object.fromEntries(
			TF_CLASSES.map((c) => [c, str(doc.skins?.[c], 128)])
		),
	});
}
