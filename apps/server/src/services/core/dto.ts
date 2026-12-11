// Explicit response mappers for core endpoints: allow-listed fields, string
// ids, never `_id` / `__v` (so new model fields never leak into the API).
import type {
	ActivityItem,
	CoreNotification,
	MeProfile,
	UserHit,
} from "@hype/contracts/core";
import type { mongoose } from "@hype/db";

type Id = mongoose.Types.ObjectId | string;

const iso = (value: unknown): string | null =>
	value instanceof Date ? value.toISOString() : null;

const HEX_COLOR_RE = /^[0-9a-f]{6}$/iu;

interface NotificationRow {
	_id: Id;
	category?: string | null;
	createdAt?: Date | null;
	message?: string | null;
	read?: boolean | null;
	title?: string | null;
	type?: string | null;
	viewed?: boolean | null;
}

export const toNotificationDto = (
	n: NotificationRow,
	href: string | null
): CoreNotification => ({
	category: n.category ?? "system",
	createdAt: iso(n.createdAt) ?? new Date(0).toISOString(),
	href,
	id: String(n._id),
	message: n.message ?? "",
	read: Boolean(n.read),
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
	createdAt: iso(a.createdAt) ?? new Date(0).toISOString(),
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
			daily[key] = iso(value);
		}
	}
	return {
		activityStreak: p.activityStreak ?? 0,
		avatar: p.avatar ?? "",
		createdAt: iso(p.createdAt),
		daily,
		id: String(p._id),
		legacyId: typeof p.legacyId === "number" ? p.legacyId : null,
		name: p.name ?? "",
		nameColor: HEX_COLOR_RE.test(p.nameColor ?? "") ? (p.nameColor ?? "") : "",
		plusUntil: iso(p.plusUntil),
		score: p.score ?? 0,
		steamId: p.steamId,
		username: p.username ?? null,
	};
}
