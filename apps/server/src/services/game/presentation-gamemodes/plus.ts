// Titan+ customisation (legacy titan/plus/**, titan/hud.sp target HUD colour,
// §16 rows 165–172, 211–212): `plus.set`, `plus.lostTrails.copy` and the
// public `plus` snapshot section. A write needs an active Titan+, except for the
// lost trails that are free for everyone (`lostTrailNeedsPlus`, #1817) and their
// presets (./lost-presets.ts, #374), and is
// per-key last-write-wins against `Profile.plusUpdatedAt` (Profile fields) or
// `GameCosmetics.updatedAt` (lost trails).
//
// The chat tag is one value (#1166): `!tag` here and the website's Custom
// Title (`/api/core/player-settings` `customTitle`) both write
// `Profile.customTitle`, and the `plus` section reads it back to the game.
// The tags of one team (#369) and the join message (#375) are set on the
// website only; the section carries them the same way.
import {
	PLAYER_SETTINGS,
	type PlayerSetting,
	type PlayerSettingKey,
} from "@hype/contracts/player-settings";
import { GameCosmeticsModel, ProfileModel, UserModel } from "@hype/db";
import {
	LOST_TRAIL_PARTICLE_POINTS,
	type LostTrailPoint,
	lostTrailNeedsPlus,
	PLUS_TAG_MAX,
	type PlusSection,
	PlusSectionSchema,
	type PlusSetPayload,
} from "@hype/game-contract";

import { shownJoinMessage } from "../../core/join-message";
import { mayUse } from "../../core/player-setting-options";
import type { EventCtx } from "../core/registry";
import type { GameProfile } from "../core/types";
import {
	actor,
	type Player,
	playerBySteamId,
	plusActive,
	requirePlus,
	stampOf,
} from "./common";
import { applyLostPreset, lostPresetsBody } from "./lost-presets";
import {
	checkLostTrail,
	lostTrailsBody,
	sanitizeTrail,
	setLostTrails,
} from "./lost-trails";

const COLOR_PREFIX_RE = /^(#|0x)/i;
const HEX6_RE = /^[0-9A-Fa-f]{1,6}$/;
/** The target HUD colour may carry an opacity: RRGGBBAA. */
const HEX8_RE = /^[0-9A-Fa-f]{8}$/;

/** Profile-backed fields: payload field → { profile path, plusUpdatedAt key }. */
const PROFILE_FIELDS = {
	hudColor: { key: "targetHudColor", path: "gameSettings.targetHudColor" },
	hudStatus: { key: "targetHudStatus", path: "targetHudStatus" },
	prefixColor: { key: "chatPrefixColor", path: "chatPrefixColor" },
	rainbowMessage: { key: "chatRainbowMessage", path: "chatRainbowMessage" },
	rainbowName: { key: "chatRainbowName", path: "chatRainbowName" },
	rainbowTag: { key: "chatRainbowTag", path: "chatRainbowTag" },
	tag: { key: "customTitle", path: "customTitle" },
	tagColor: { key: "customTitleColor", path: "customTitleColor" },
	trailColor: { key: "trailColor", path: "trailColor" },
	trailType: { key: "trailType", path: "trailType" },
} as const;

type ProfileField = keyof typeof PROFILE_FIELDS;

const LIST = PLAYER_SETTINGS as readonly (PlayerSetting & {
	key: PlayerSettingKey;
})[];

const TITLE_SETTING = LIST.find(({ key }) => key === "customTitle");

const STATUS_SETTING = LIST.find(({ key }) => key === "targetHudStatus");

/** The option of a HUD status, undefined for a value that is none. */
const statusOption = (value: unknown) =>
	STATUS_SETTING?.type === "choice"
		? STATUS_SETTING.options.find((option) => option.value === value)
		: undefined;

/** May this account show this HUD status now? The role is read only for a staff one. */
async function mayShowStatus(
	value: unknown,
	userId: unknown,
	session: EventCtx["session"] | null = null
): Promise<boolean> {
	const option = statusOption(value);
	if (!option) {
		return false;
	}
	if (option.access === undefined) {
		return true;
	}
	const user = await UserModel.findById(userId, { role: 1 }, { session }).lean<{
		role?: string;
	}>();
	return mayUse(option.access, { plus: true, role: user?.role });
}

/**
 * The website's Custom Title limit: a tag set in game is stored no longer, so
 * the website shows all of it and saving it there keeps it whole.
 */
export const TAG_MAX =
	TITLE_SETTING?.type === "text" ? TITLE_SETTING.maxLength : PLUS_TAG_MAX;

/**
 * Last-write-wins for a player's own command. The game stamps events in whole
 * seconds and the website in milliseconds, so a website write within the
 * command's second is not newer than it: the later `!tag` must not be dropped
 * because the game clock rounded it down (#1166).
 */
function commandIsNewest(ctx: EventCtx, ...stamps: (Date | null)[]): boolean {
	const second = ctx.occurredAt.getTime();
	return stamps.every(
		(s) => s === null || Math.floor(s.getTime() / 1000) * 1000 <= second
	);
}

async function setProfileField(
	ctx: EventCtx,
	player: Player,
	field: ProfileField,
	value: boolean | number | string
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
	if (!commandIsNewest(ctx, ...stamps)) {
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

/** The rainbow chat colours (#168): 0 or 1 in game, a switch on the profile. */
const RAINBOW_FIELDS: ReadonlySet<ProfileField> = new Set([
	"rainbowMessage",
	"rainbowName",
	"rainbowTag",
]);

/** What the profile stores for the value the game sent. */
function storedValue(
	field: ProfileField,
	value: number | string
): boolean | number | string {
	if (RAINBOW_FIELDS.has(field)) {
		return value === 1;
	}
	return field === "tag" ? String(value).slice(0, TAG_MAX).trim() : value;
}

export async function applyPlusSet(
	ctx: EventCtx,
	p: PlusSetPayload
): Promise<{ applied: string[]; ignored: string[] }> {
	const player = actor(ctx);
	if (p.field === "lostTrail") {
		const points = p.point === "all" ? LOST_TRAIL_PARTICLE_POINTS : [p.point];
		for (const point of points) {
			checkLostTrail(ctx, point, p.value);
		}
		if (lostTrailNeedsPlus(p.point, p.value)) {
			await requirePlus(ctx, player);
		}
		const values = Object.fromEntries(points.map((pt) => [pt, p.value]));
		return await setLostTrails(ctx, player, points, values);
	}
	if (p.field === "lostPreset") {
		return await applyLostPreset(ctx, player, p);
	}
	await requirePlus(ctx, player);
	if (
		p.field === "hudStatus" &&
		!(await mayShowStatus(p.value, player.userId, ctx.session))
	) {
		ctx.reject("INVALID_VALUE", "You cannot use this HUD status");
	}
	const { key } = PROFILE_FIELDS[p.field];
	const value = storedValue(p.field, p.value);
	const ok = await setProfileField(ctx, player, p.field, value);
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
	// Without Titan+ a point with a taunt effect is not copied: the player's own stays.
	const plus = await plusActive(ctx, player.userId, ctx.occurredAt);
	const points = LOST_TRAIL_PARTICLE_POINTS.filter(
		(pt) => plus || !lostTrailNeedsPlus(pt, values[pt] ?? "")
	);
	if (points.length === 0) {
		await requirePlus(ctx, player);
	}
	const { applied } = await setLostTrails(ctx, player, points, values);
	const after = await GameCosmeticsModel.findOne(
		{ steamId: player.steamId },
		{ lostTrails: 1 },
		{ session: ctx.session }
	).lean<{ lostTrails?: Partial<Record<LostTrailPoint, string>> }>();
	return { applied, lostTrails: lostTrailsBody(after?.lostTrails) };
}

/* --------------------------------- section --------------------------------- */

/**
 * Legacy colours may carry `#`/`0x` or junk, or miss their leading zeros (the
 * plugins read only 6 digits): RRGGBB, or RRGGBBAA where the colour has an
 * opacity.
 */
function hex(v: unknown, alpha = false): string {
	if (typeof v !== "string") {
		return "";
	}
	const clean = v.replace(COLOR_PREFIX_RE, "");
	return HEX6_RE.test(clean) || (alpha && HEX8_RE.test(clean))
		? clean.toUpperCase().padStart(6, "0")
		: "";
}

/** A stored chat tag, no longer than the game takes it. */
const tag = (v: unknown): string =>
	typeof v === "string" ? v.slice(0, PLUS_TAG_MAX) : "";

/** A stored switch as the plugins read it. */
const bit = (v: unknown): number => (v === true ? 1 : 0);

/** Deterministic `plus` section body. */
export async function loadPlus(
	steamId: string,
	profile: GameProfile | null
): Promise<PlusSection> {
	const doc = await GameCosmeticsModel.findOne(
		{ steamId },
		{ lostPresets: 1, lostTrails: 1 }
	).lean<{
		lostPresets?: unknown;
		lostTrails?: Partial<Record<LostTrailPoint, unknown>>;
	}>();
	const trailType = Number(profile?.trailType ?? 0);
	// A status they may no longer use falls back to the worn title.
	const hudStatus = Number(profile?.targetHudStatus ?? 0);
	return PlusSectionSchema.parse({
		chatPrefixColor: hex(profile?.chatPrefixColor),
		chatRainbowMessage: bit(profile?.chatRainbowMessage),
		chatRainbowName: bit(profile?.chatRainbowName),
		chatRainbowTag: bit(profile?.chatRainbowTag),
		customTitle: tag(profile?.customTitle),
		customTitleBlu: tag(profile?.customTitleBlu),
		customTitleBluColor: hex(profile?.customTitleBluColor),
		customTitleColor: hex(profile?.customTitleColor),
		customTitleRed: tag(profile?.customTitleRed),
		customTitleRedColor: hex(profile?.customTitleRedColor),
		joinMessage: shownJoinMessage(profile?.joinMessage),
		lostPresets: lostPresetsBody(doc?.lostPresets),
		lostTrails: lostTrailsBody(doc?.lostTrails),
		targetHudColor: hex(profile?.gameSettings?.targetHudColor, true),
		targetHudStatus:
			hudStatus !== 0 && (await mayShowStatus(hudStatus, profile?.userId))
				? hudStatus
				: 0,
		trailColor: hex(profile?.trailColor),
		trailType:
			Number.isInteger(trailType) && trailType >= 0 && trailType <= 3
				? trailType
				: 0,
	});
}
