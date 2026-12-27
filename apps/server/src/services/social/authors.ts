// Author summaries (name, avatar, colour, level, badge) for feed/blog/profile
// rendering. Replaces the legacy per-row `role` + `user` lookups (N+1).
import { highestRole, type Role } from "@hype/auth";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NameTags } from "@hype/contracts/name-tags";
import type { PlayerMarkFields } from "@hype/contracts/player-marks";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import type { mongoose } from "@hype/db";

import {
	BIRTHDAY_PROFILE_FIELDS,
	isBirthdayToday,
	type StoredBirthday,
} from "../core/birthday";
import { loadPlayerMarks } from "../core/player-marks";
import { levelTag, type ShownLevelSource } from "../core/shown-level";
import {
	isPlusActive,
	loadUserCards,
	USER_BADGE_LABELS,
	userBadge,
} from "../core/user-cards";
import {
	FLAIR_PROFILE_FIELD,
	flairRefOf,
	UNUSUAL_PROFILE_FIELD,
} from "../flair/ref";
import {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
} from "../inventory/name-tags";
import { titleRefOf } from "../titles/holders";

export type BadgeKind = "root" | "admin" | "mod" | "plus";

export interface Badge {
	kind: BadgeKind;
	label: string;
}

/**
 * Legacy badge priority: root (shown as 'Admin') > admin 'Admin' > mod 'Mod' > plus 'Titan+'.
 * Accepts a raw (possibly multi-role, e.g. "admin,mod") role string.
 */
export function badgeFor(
	roleRaw: Role | string | null | undefined,
	plus: boolean
): Badge | null {
	const kind = userBadge(roleRaw, plus);
	return kind ? { kind, label: USER_BADGE_LABELS[kind] } : null;
}

/** `contributor` and `guild`: the marks beside the name (#766). */
export interface AuthorSummary extends PlayerMarkFields {
	avatar: string;
	badge: Badge | null;
	/** True while it is this player's birthday (core/birthday.ts). */
	birthday: boolean;
	/** Equipped flair ids, null when nothing is worn (services/flair/ref.ts). */
	flair: FlairLoadout | null;
	id: string;
	legacyId: number | string | null;
	level: number;
	name: string;
	nameColor: string;
	plus: boolean;
	/** Rebirths so far; no name shows them (#1916). Absent without one. */
	rebirths?: number;
	/** As others see it: "user" for undercover staff (#1242). Never for a permission. */
	role: Role;
	steamId: string;
	/** Name tags of the active loadout preset (null when none is worn). */
	tags: NameTags | null;
	/** The title beside their name right now (titles/holders.ts), absent without one. */
	title?: TitleRef;
	username: string | null;
}

interface ProfileLean {
	avatar?: string;
	birthday?: StoredBirthday | null;
	flair?: unknown;
	gameSettings?: unknown;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	plusUntil?: Date | null;
	rebirth?: ShownLevelSource["rebirth"];
	score?: number;
	settings?: { timezone?: string | null; undercover?: boolean | null } | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
	username?: string | null;
	wardrobe?: unknown;
}

// `settings.undercover`: staff who go undercover (#1242) show no staff badge.
export const AUTHOR_PROFILE_FIELDS = `userId steamId name avatar nameColor score rebirth plusUntil username legacyId settings.undercover ${FLAIR_PROFILE_FIELD} ${UNUSUAL_PROFILE_FIELD} ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`;

export function toAuthorSummary(
	profile: ProfileLean,
	roleRaw: string | null | undefined,
	fallback?: { name?: string; image?: string | null }
): AuthorSummary {
	const role = highestRole(profile.settings?.undercover ? null : roleRaw);
	// Author cards: a paid Titan+ only, staff are not Plus (core/badges).
	const plus = isPlusActive(profile.plusUntil);
	return {
		avatar: profile.avatar || fallback?.image || "",
		badge: badgeFor(role, plus),
		birthday: isBirthdayToday(profile),
		flair: flairRefOf(profile),
		id: String(profile.userId),
		legacyId: profile.legacyId ?? null,
		...levelTag(profile),
		name: profile.name || fallback?.name || "Unknown",
		nameColor: profile.nameColor ?? "",
		plus,
		role,
		steamId: profile.steamId,
		tags: null,
		title: titleRefOf(profile.userId) ?? undefined,
		username: profile.username ?? null,
	};
}

/**
 * `toAuthorSummary` for a list of profiles (selected with
 * `AUTHOR_PROFILE_FIELDS`), with their name tags in one batched read.
 */
export async function toAuthorSummaries<P extends ProfileLean>(
	profiles: P[],
	roleOf: (profile: P) => string | null | undefined,
	fallbackOf?: (profile: P) => { name?: string; image?: string | null }
): Promise<AuthorSummary[]> {
	const [tags, marks] = await Promise.all([
		loadNameTags(
			profiles.map((p) => ({
				preset: activeLoadoutPreset(p.gameSettings),
				userId: p.userId,
			}))
		),
		loadPlayerMarks(profiles.map((p) => String(p.userId))),
	]);
	return profiles.map((p) => {
		const mark = marks.get(String(p.userId));
		return {
			...toAuthorSummary(p, roleOf(p), fallbackOf?.(p)),
			contributor: mark?.contributor ?? null,
			guild: mark?.guild ?? null,
			tags: tags.get(String(p.userId)) ?? null,
		};
	});
}

/** Batch-load author summaries keyed by user id string. */
export async function loadAuthors(
	ids: Iterable<string | mongoose.Types.ObjectId | null | undefined>
): Promise<Map<string, AuthorSummary>> {
	const cards = await loadUserCards(ids);
	const result = new Map<string, AuthorSummary>();
	for (const [id, card] of cards) {
		if (card.hasProfile) {
			result.set(id, {
				avatar: card.avatar,
				badge: card.badge
					? { kind: card.badge, label: USER_BADGE_LABELS[card.badge] }
					: null,
				birthday: card.birthday,
				contributor: card.contributor ?? null,
				flair: card.flair,
				guild: card.guild ?? null,
				id,
				legacyId: card.legacyId,
				level: card.level,
				name: card.name,
				nameColor: card.nameColor,
				plus: card.plus,
				rebirths: card.rebirths,
				role: card.undercover ? "user" : card.role,
				steamId: card.steamId,
				tags: card.tags,
				title: card.title,
				username: card.username,
			});
		}
	}
	return result;
}

/** Placeholder for authors whose profile no longer exists. */
export const unknownAuthor = (id: string): AuthorSummary => ({
	avatar: "",
	badge: null,
	birthday: false,
	flair: null,
	id,
	legacyId: null,
	level: 1,
	name: "Unknown",
	nameColor: "",
	plus: false,
	role: "user",
	steamId: "",
	tags: null,
	username: null,
});
