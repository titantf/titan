// One batched Profile + User lookup for every "author card" (name, avatar,
// colour, level, badge). Packages map a UserCard onto their own wire DTO
// (forum ForumAuthor, chat ChatAuthor, social AuthorSummary, workshop
// AuthorView) instead of each re-querying and re-deriving badge/level rules.
import type { Role } from "@hype/auth";
import { highestRole } from "@hype/auth";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NameTags } from "@hype/contracts/name-tags";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { mongoose, ProfileModel, UserModel } from "@hype/db";

import { FLAIR_PROFILE_FIELD, flairRefOf } from "../flair/ref";
import {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
} from "../inventory/name-tags";
import { currentRows, titleRefOf } from "../titles/holders";
import type { UserBadge } from "./badges";
import { isPlusActive, userBadge } from "./badges";
import type { StoredBirthday } from "./birthday";
import { BIRTHDAY_PROFILE_FIELDS, isBirthdayToday } from "./birthday";
import { calculateLevel } from "./level";

export {
	isPlusActive,
	MASTER_STEAM_ID,
	USER_BADGE_LABELS,
	type UserBadge,
	userBadge,
} from "./badges";

export interface UserCard {
	avatar: string;
	badge: UserBadge | null;
	/** True while it is this player's birthday (core/birthday.ts). */
	birthday: boolean;
	/** Equipped flair ids, null when nothing is worn (services/flair/ref.ts). */
	flair: FlairLoadout | null;
	/** False when only the auth user exists (no Profile row yet). */
	hasProfile: boolean;
	legacyId: number | string | null;
	level: number;
	name: string;
	nameColor: string;
	plus: boolean;
	plusUntil: Date | null;
	role: Role;
	/** Stored role string as-is (for package-specific rules). */
	roleRaw: string | null;
	score: number;
	steamId: string;
	/** Name tags of the active loadout preset, null when none is worn. */
	tags: NameTags | null;
	/** The title beside their name right now (titles/holders.ts), undefined without one. */
	title: TitleRef | undefined;
	userId: string;
	username: string | null;
}

interface ProfileRow {
	avatar?: string;
	birthday?: StoredBirthday | null;
	flair?: unknown;
	gameSettings?: unknown;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	plusUntil?: Date | null;
	score?: number;
	settings?: { timezone?: string | null } | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
	username?: string | null;
}

interface UserRow {
	_id: mongoose.Types.ObjectId;
	image?: string | null;
	name?: string;
	role?: string | null;
	steamId?: string | null;
}

const PROFILE_FIELDS = `userId steamId name avatar nameColor score plusUntil username legacyId ${FLAIR_PROFILE_FIELD} ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`;

function toCard(
	userId: string,
	profile: ProfileRow | undefined,
	user: UserRow | undefined,
	now: number
): UserCard {
	const roleRaw = user?.role ?? null;
	const plusUntil = profile?.plusUntil ?? null;
	const score = profile?.score ?? 0;
	return {
		avatar: profile?.avatar || user?.image || "",
		badge: userBadge(roleRaw, plusUntil, now),
		birthday: isBirthdayToday(profile, new Date(now)),
		flair: flairRefOf(profile),
		hasProfile: Boolean(profile),
		legacyId: profile?.legacyId ?? null,
		level: calculateLevel(score),
		name: profile?.name || user?.name || "Unknown",
		nameColor: profile?.nameColor ?? "",
		plus: isPlusActive(plusUntil, now),
		plusUntil,
		role: highestRole(roleRaw),
		roleRaw,
		score,
		steamId: profile?.steamId ?? user?.steamId ?? "",
		tags: null,
		title: titleRefOf(userId, new Date(now)) ?? undefined,
		userId,
		username: profile?.username ?? null,
	};
}

/** Fill `tags` of the cards (one batched read for the whole list). */
async function withTags(
	cards: Map<string, UserCard>,
	profiles: ProfileRow[]
): Promise<Map<string, UserCard>> {
	const tags = await loadNameTags(
		profiles.map((p) => ({
			preset: activeLoadoutPreset(p.gameSettings),
			userId: p.userId,
		}))
	);
	for (const card of cards.values()) {
		card.tags = tags.get(card.userId) ?? null;
	}
	return cards;
}

/**
 * Batch-load cards keyed by user id string (`by: "userId"`, default) or by
 * SteamID64 (`by: "steamId"`). Ids with neither a profile nor a user are
 * absent from the map; callers pick their own placeholder.
 */
export async function loadUserCards(
	ids: Iterable<string | mongoose.Types.ObjectId | null | undefined>,
	{ by = "userId" }: { by?: "userId" | "steamId" } = {}
): Promise<Map<string, UserCard>> {
	const unique = [
		...new Set(
			[...ids]
				.filter((id): id is string | mongoose.Types.ObjectId => Boolean(id))
				.map(String)
		),
	];
	const cards = new Map<string, UserCard>();
	if (unique.length === 0) {
		return cards;
	}
	const now = Date.now();
	// The cached list of title holders, fresh also outside a request (chat, jobs).
	await currentRows(new Date(now));
	if (by === "steamId") {
		const profiles = await ProfileModel.find({ steamId: { $in: unique } })
			.select(PROFILE_FIELDS)
			.lean<ProfileRow[]>();
		const users = await UserModel.find({
			_id: { $in: profiles.map((p) => p.userId) },
		})
			.select("role name image steamId")
			.lean<UserRow[]>();
		const userById = new Map(users.map((u) => [String(u._id), u]));
		for (const p of profiles) {
			const userId = String(p.userId);
			cards.set(p.steamId, toCard(userId, p, userById.get(userId), now));
		}
		return withTags(cards, profiles);
	}
	const objectIds = unique
		.filter((id) => mongoose.Types.ObjectId.isValid(id))
		.map((id) => new mongoose.Types.ObjectId(id));
	if (objectIds.length === 0) {
		return cards;
	}
	const [profiles, users] = await Promise.all([
		ProfileModel.find({ userId: { $in: objectIds } })
			.select(PROFILE_FIELDS)
			.lean<ProfileRow[]>(),
		UserModel.find({ _id: { $in: objectIds } })
			.select("role name image steamId")
			.lean<UserRow[]>(),
	]);
	const profileByUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const userById = new Map(users.map((u) => [String(u._id), u]));
	for (const id of objectIds) {
		const key = String(id);
		const profile = profileByUser.get(key);
		const user = userById.get(key);
		if (profile || user) {
			cards.set(key, toCard(key, profile, user, now));
		}
	}
	return withTags(cards, profiles);
}

/** Profile-only card (no role/level) for casino, coinflip, market, challenges and events. */
export interface ProfileCard {
	avatar: string;
	/** Equipped flair ids, null when nothing is worn (services/flair/ref.ts). */
	flair: FlairLoadout | null;
	legacyId: number | string | null;
	/** Stored display name; "" when unset (callers choose their placeholder). */
	name: string;
	nameColor: string;
	steamId: string;
	userId: string;
}

/**
 * Batch-load profile cards keyed by user id string (`by: "userId"`, default)
 * or by SteamID64 (`by: "steamId"`). Pass `session` to read inside a
 * transaction. Ids without a Profile are absent from the map.
 */
export async function loadProfileCards(
	ids: Iterable<string | mongoose.Types.ObjectId | null | undefined>,
	{
		by = "userId",
		session,
	}: { by?: "userId" | "steamId"; session?: mongoose.ClientSession | null } = {}
): Promise<Map<string, ProfileCard>> {
	const unique = [
		...new Set(
			[...ids]
				.filter((id): id is string | mongoose.Types.ObjectId => Boolean(id))
				.map(String)
		),
	];
	const cards = new Map<string, ProfileCard>();
	const userIds = unique
		.filter((id) => mongoose.Types.ObjectId.isValid(id))
		.map((id) => new mongoose.Types.ObjectId(id));
	if ((by === "steamId" ? unique : userIds).length === 0) {
		return cards;
	}
	const filter: Record<string, unknown> =
		by === "steamId"
			? { steamId: { $in: unique } }
			: { userId: { $in: userIds } };
	const rows = await ProfileModel.find(
		filter,
		{
			avatar: 1,
			[FLAIR_PROFILE_FIELD]: 1,
			legacyId: 1,
			name: 1,
			nameColor: 1,
			steamId: 1,
			userId: 1,
		},
		{ session: session ?? undefined }
	).lean<ProfileRow[]>();
	for (const p of rows) {
		cards.set(by === "steamId" ? p.steamId : String(p.userId), {
			avatar: p.avatar ?? "",
			flair: flairRefOf(p),
			legacyId: p.legacyId ?? null,
			name: p.name ?? "",
			nameColor: p.nameColor ?? "",
			steamId: p.steamId,
			userId: String(p.userId),
		});
	}
	return cards;
}
