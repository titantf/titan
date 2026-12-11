// Titan+ customisation (legacy titan/plus/**, titan/hud.sp target HUD colour,
// §16 rows 165–172, 211–212): `plus.set`, `plus.lostTrails.copy` and the
// public `plus` snapshot section. Every write needs an active Titan+ and is
// per-key last-write-wins against `Profile.plusUpdatedAt` (Profile fields) or
// `GameCosmetics.updatedAt` (lost trails).
import { GameCosmeticsModel, ProfileModel } from "@hype/db";
import type {
	LostTrailPoint,
	PlusSection,
	PlusSetPayload,
} from "@hype/game-contract";
import {
	COSMETIC_RANDOM,
	LOST_TRAIL_PARTICLE_POINTS,
	LOST_TRAIL_PARTICLES,
	LOST_TRAIL_POINTS,
	LOST_TRAIL_SPECIAL,
	PLUS_TAG_MAX,
	PlusSectionSchema,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { GameProfile } from "../core/types";
import type { Player } from "./common";
import {
	actor,
	cosmeticsDoc,
	isNewest,
	playerBySteamId,
	requirePlus,
	stampOf,
} from "./common";

const COLOR_PREFIX_RE = /^(?:#|0x)/iu;
const HEX6_RE = /^[0-9A-Fa-f]{1,6}$/u;

const PARTICLES = new Set<string>(LOST_TRAIL_PARTICLES);
const SPECIAL = new Set<string>(LOST_TRAIL_SPECIAL);

/** Profile-backed fields: payload field → { profile path, plusUpdatedAt key }. */
const PROFILE_FIELDS = {
	hudColor: { key: "targetHudColor", path: "gameSettings.targetHudColor" },
	tag: { key: "customTitle", path: "customTitle" },
	tagColor: { key: "customTitleColor", path: "customTitleColor" },
	trailColor: { key: "trailColor", path: "trailColor" },
	trailType: { key: "trailType", path: "trailType" },
} as const;

type ProfileField = keyof typeof PROFILE_FIELDS;

function checkLostTrail(ctx: EventCtx, point: string, value: string) {
	if (value === "" || value === COSMETIC_RANDOM) {
		return;
	}
	const allowed = point === "special" ? SPECIAL : PARTICLES;
	if (!allowed.has(value)) {
		ctx.reject("INVALID_VALUE", `Unknown lost trail ${value}`);
	}
}

async function setProfileField(
	ctx: EventCtx,
	player: Player,
	field: ProfileField,
	value: string | number
): Promise<boolean> {
	const { key, path } = PROFILE_FIELDS[field];
	const profile = await ProfileModel.findOne(
		{ userId: player.userId },
		{ gameSettingsUpdatedAt: 1, plusUpdatedAt: 1 },
		{ session: ctx.session }
	).lean<{ gameSettingsUpdatedAt?: unknown; plusUpdatedAt?: unknown }>();
	const stamps = [stampOf(profile?.plusUpdatedAt, key)];
	const $set: Record<string, unknown> = {
		[path]: value,
		[`plusUpdatedAt.${key}`]: ctx.occurredAt,
	};
	if (field === "hudColor") {
		// The colour is also a game setting: keep the settings LWW map coherent.
		stamps.push(stampOf(profile?.gameSettingsUpdatedAt, key));
		$set[`gameSettingsUpdatedAt.${key}`] = ctx.occurredAt;
	}
	if (!isNewest(ctx, ...stamps)) {
		return false;
	}
	await ProfileModel.updateOne(
		{ userId: player.userId },
		{ $set },
		{ session: ctx.session }
	);
	ctx.touch(player.steamId, "plus");
	if (field === "hudColor") {
		ctx.touch(player.steamId, "settings");
	}
	return true;
}

async function setLostTrails(
	ctx: EventCtx,
	player: Player,
	points: readonly LostTrailPoint[],
	values: Partial<Record<LostTrailPoint, string>>
): Promise<{ applied: string[]; ignored: string[] }> {
	const doc = await cosmeticsDoc(ctx, player);
	const applied: string[] = [];
	const ignored: string[] = [];
	const $set: Record<string, unknown> = {};
	for (const point of points) {
		const key = `lostTrails.${point}`;
		if (!isNewest(ctx, stampOf(doc.updatedAt, key))) {
			ignored.push(key);
			continue;
		}
		$set[key] = values[point] ?? "";
		$set[`updatedAt.${key}`] = ctx.occurredAt;
		applied.push(key);
	}
	if (applied.length > 0) {
		await GameCosmeticsModel.updateOne(
			{ steamId: player.steamId },
			{ $set },
			{ session: ctx.session }
		);
		ctx.touch(player.steamId, "plus");
	}
	return { applied, ignored };
}

export async function applyPlusSet(
	ctx: EventCtx,
	p: PlusSetPayload
): Promise<{ applied: string[]; ignored: string[] }> {
	const player = actor(ctx);
	await requirePlus(ctx, player);
	if (p.field === "lostTrail") {
		const points = p.point === "all" ? LOST_TRAIL_PARTICLE_POINTS : [p.point];
		for (const point of points) {
			checkLostTrail(ctx, point, p.value);
		}
		const values = Object.fromEntries(points.map((pt) => [pt, p.value]));
		return await setLostTrails(ctx, player, points, values);
	}
	const { key } = PROFILE_FIELDS[p.field];
	const ok = await setProfileField(ctx, player, p.field, p.value);
	return ok ? { applied: [key], ignored: [] } : { applied: [], ignored: [key] };
}

export async function applyLostTrailsCopy(
	ctx: EventCtx,
	p: { fromSteamId: string }
): Promise<{ applied: string[]; lostTrails: PlusSection["lostTrails"] }> {
	const player = actor(ctx);
	if (p.fromSteamId === player.steamId) {
		ctx.reject("INVALID_TARGET", "Cannot copy your own lost trails");
	}
	await requirePlus(ctx, player);
	await playerBySteamId(ctx, p.fromSteamId);
	const source = await GameCosmeticsModel.findOne(
		{ steamId: p.fromSteamId },
		{ lostTrails: 1 },
		{ session: ctx.session }
	).lean<{ lostTrails?: Partial<Record<LostTrailPoint, string>> }>();
	const values = Object.fromEntries(
		LOST_TRAIL_PARTICLE_POINTS.map((pt) => [
			pt,
			sanitizeTrail(pt, source?.lostTrails?.[pt]),
		])
	);
	const { applied } = await setLostTrails(
		ctx,
		player,
		LOST_TRAIL_PARTICLE_POINTS,
		values
	);
	const after = await GameCosmeticsModel.findOne(
		{ steamId: player.steamId },
		{ lostTrails: 1 },
		{ session: ctx.session }
	).lean<{ lostTrails?: Partial<Record<LostTrailPoint, string>> }>();
	return { applied, lostTrails: lostTrailsBody(after?.lostTrails) };
}

/* --------------------------------- section --------------------------------- */

/** Stored value → allow-listed value ("" for anything unknown). */
function sanitizeTrail(point: LostTrailPoint, v: unknown): string {
	if (typeof v !== "string" || v === "") {
		return "";
	}
	if (v === COSMETIC_RANDOM) {
		return v;
	}
	return (point === "special" ? SPECIAL : PARTICLES).has(v) ? v : "";
}

function lostTrailsBody(
	stored: Partial<Record<LostTrailPoint, unknown>> | undefined
): PlusSection["lostTrails"] {
	return Object.fromEntries(
		LOST_TRAIL_POINTS.map((pt) => [pt, sanitizeTrail(pt, stored?.[pt])])
	) as PlusSection["lostTrails"];
}

/** Legacy colours may carry `#`/`0x` or junk: keep up to 6 hex digits. */
function hex(v: unknown): string {
	if (typeof v !== "string") {
		return "";
	}
	const clean = v.replace(COLOR_PREFIX_RE, "");
	return HEX6_RE.test(clean) ? clean.toUpperCase() : "";
}

/** Deterministic `plus` section body. */
export async function loadPlus(
	steamId: string,
	profile: GameProfile | null
): Promise<PlusSection> {
	const doc = await GameCosmeticsModel.findOne(
		{ steamId },
		{ lostTrails: 1 }
	).lean<{ lostTrails?: Partial<Record<LostTrailPoint, unknown>> }>();
	const trailType = Number(profile?.trailType ?? 0);
	return PlusSectionSchema.parse({
		customTitle:
			typeof profile?.customTitle === "string"
				? profile.customTitle.slice(0, PLUS_TAG_MAX)
				: "",
		customTitleColor: hex(profile?.customTitleColor),
		lostTrails: lostTrailsBody(doc?.lostTrails),
		targetHudColor: hex(profile?.gameSettings?.targetHudColor),
		trailColor: hex(profile?.trailColor),
		trailType:
			Number.isInteger(trailType) && trailType >= 0 && trailType <= 3
				? trailType
				: 0,
	});
}
