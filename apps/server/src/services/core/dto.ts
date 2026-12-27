// Explicit response mappers for core endpoints: allow-listed fields, string
// ids, never `_id` / `__v` (so new model fields never leak into the API).

import type {
	ActivityItem,
	CoreNotification,
	MeProfile,
	NotificationActor,
	NotificationRewards,
	UserHit,
} from "@hype/contracts/core";
import type { mongoose } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

type Id = mongoose.Types.ObjectId | string;

const HEX_COLOR_RE = /^[0-9a-f]{6}$/i;

interface NotificationRow {
	_id: Id;
	category?: string | null;
	createdAt?: Date | null;
	message?: string | null;
	payload?: unknown;
	read?: boolean | null;
	title?: string | null;
	type?: string | null;
	viewed?: boolean | null;
}

/** The party of a party's notification (../servers/party/notices.ts). */
function partyOf(payload: unknown): { partyId?: string } {
	const { partyId } = (payload ?? {}) as { partyId?: unknown };
	return typeof partyId === "string" ? { partyId } : {};
}

export const toNotificationDto = (
	n: NotificationRow,
	href: string | null,
	actor: NotificationActor | null = null,
	rewards?: NotificationRewards
): CoreNotification => ({
	actor,
	category: n.category ?? "system",
	createdAt: isoOrNull(n.createdAt) ?? new Date(0).toISOString(),
	href,
	id: String(n._id),
	message: n.message ?? "",
	...partyOf(n.payload),
	read: Boolean(n.read),
	...(rewards ? { rewards } : {}),
	title: n.title ?? "",
	type: n.type ?? "",
	viewed: Boolean(n.viewed),
});

interface ActivityRow {
	_id: Id;
	createdAt?: Date | null;
	payload?: unknown;
	refId?: unknown;
	refType?: string | null;
	type?: string | null;
}

export const toActivityDto = (
	a: ActivityRow,
	actor: UserHit | null
): ActivityItem => ({
	actor,
	createdAt: isoOrNull(a.createdAt) ?? new Date(0).toISOString(),
	id: String(a._id),
	payload:
		a.payload && typeof a.payload === "object"
			? (a.payload as Record<string, unknown>)
			: null,
	...(a.refId === undefined || a.refId === null
		? {}
		: { refId: String(a.refId) }),
	...(a.refType ? { refType: a.refType } : {}),
	type: a.type ?? "",
});

interface MeProfileRow {
	_id: Id;
	activityStreak?: number | null;
	avatar?: string | null;
	createdAt?: Date | null;
	daily?: unknown;
	legacyId?: unknown;
	name?: string | null;
	nameColor?: string | null;
	plusUntil?: Date | null;
	score?: number | null;
	steamId: string;
	username?: string | null;
}

/** The viewer's own profile on `/api/core/me` (allow-list, not the document). */
export function toMeProfileDto(p: MeProfileRow): MeProfile {
	const daily: Record<string, string | null> = {};
	if (p.daily && typeof p.daily === "object") {
		for (const [key, value] of Object.entries(p.daily)) {
			daily[key] = isoOrNull(value);
		}
	}
	return {
		activityStreak: p.activityStreak ?? 0,
		avatar: p.avatar ?? "",
		createdAt: isoOrNull(p.createdAt),
		daily,
		id: String(p._id),
		legacyId: typeof p.legacyId === "number" ? p.legacyId : null,
		name: p.name ?? "",
		nameColor: HEX_COLOR_RE.test(p.nameColor ?? "") ? (p.nameColor ?? "") : "",
		plusUntil: isoOrNull(p.plusUntil),
		score: p.score ?? 0,
		steamId: p.steamId,
		username: p.username ?? null,
	};
}
