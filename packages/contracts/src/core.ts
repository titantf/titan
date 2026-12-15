// Response shapes of the core API (apps/server/src/routes/core*.ts), shared
// by web, native and the extension. The server builds these with explicit DTO
// mappers (`services/core/dto.ts`): ids are strings, never `_id` / `__v`.
import type { AgeStatus } from "./age";
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { HomeTitleHolder } from "./titles";
import type { TitleRef } from "./titles-catalog";

export interface Balances {
	/** Integer cents. Format with `formatCredits`. */
	credits: number;
	gems: number;
	luckycoins: number;
	tokens: number;
}

export interface MeUser {
	id: string;
	image: string | null;
	name: string;
	role: string;
	steamId: string | null;
}

/** Allow-listed subset of the viewer's Profile returned by `GET /api/core/me`. */
export interface MeProfile {
	activityStreak: number;
	avatar: string;
	createdAt: string | null;
	/** Last completion time per daily activity task (ISO strings). */
	daily: Record<string, string | null>;
	id: string;
	legacyId: number | null;
	name: string;
	nameColor: string;
	plusUntil: string | null;
	score: number;
	steamId: string;
	username: string | null;
}

/** A "New" badge id (`arcade`, `titan-farm`): lower case letters, digits and dashes, 1 to 40 characters. */
export const SEEN_BADGE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Ids one `PUT /api/core/seen-badges` call may carry. */
export const SEEN_BADGE_IDS_PER_CALL = 20;
/** Ids kept per account; ids sent past it are not stored. */
export const SEEN_BADGES_MAX = 200;

/** `PUT /api/core/seen-badges` body. */
export interface SeenBadgesInput {
	ids: string[];
}

/** `PUT /api/core/seen-badges` answer: the account's full list after the write. */
export interface SeenBadgesResponse {
	seenBadges: string[];
}

/** `GET /api/core/me` (401 when signed out). */
export interface Me {
	/**
	 * The player's age answers (contracts/age.ts). Absent from an older
	 * server: clients treat that as not confirmed.
	 */
	age?: AgeStatus;
	balances: Balances;
	level: number;
	plus: boolean;
	profile: MeProfile | null;
	/** "New" badge ids this account has opened, oldest first (`[]` when none). */
	seenBadges: string[];
	unreadNotifications: number;
	unviewedNotifications: number;
	user: MeUser;
}

export interface UserHit {
	avatar: string;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	/** Equipped flair ids (`null` when nothing is worn). */
	flair?: FlairLoadout | null;
	legacyId: number | null;
	level: number;
	name: string;
	nameColor: string;
	steamId: string;
	/** Name tags of the active loadout preset (`null` when none is worn). */
	tags?: NameTags | null;
	/** The title they hold right now (titles-catalog), absent without one. */
	title?: TitleRef | null;
	userId: string;
	username: string | null;
}

/**
 * The player who caused a notification (liked, commented, followed...).
 * `steamId` null: the account is gone or unknown, so no link and no card.
 */
export interface NotificationActor {
	avatar: string | null;
	name: string | null;
	steamId: string | null;
}

export interface CoreNotification {
	/** Who acted; null for system notifications with no sender. */
	actor?: NotificationActor | null;
	category: string;
	createdAt: string;
	href: string | null;
	id: string;
	message: string;
	read: boolean;
	title: string;
	type: string;
	viewed: boolean;
}

export interface NotificationSummary {
	/** Counts per category within the chosen year and search (category ignored). */
	byCategory?: Record<string, { total: number; unread: number }>;
	categories: string[];
	total: number;
	unread: number;
	unviewed: number;
	/** Years that hold at least one notification, newest first. */
	years?: number[];
}

export interface GameSettings {
	[key: string]: boolean | number | string;
}

export interface SettingsResponse {
	/** Saved birthday (day + month, no year); lock dates are ISO strings. */
	birthday: {
		day: number | null;
		/** Edits are free until then (24 h after a new value), else null. */
		editableUntil: string | null;
		/** No change before then, else null (changeable now). */
		lockedUntil: string | null;
		month: number | null;
	};
	customization: {
		dark: number;
		darkSidebar: boolean;
		/** "Full width" in Settings: every page uses the whole window. */
		fullWidth: boolean;
		intensity: number;
		inverseNavbar: boolean;
		navbar: string;
		theme: string;
	};
	game: GameSettings;
	general: {
		bio: string;
		contactEmail: string;
		statusText: string;
		timezone: string;
		username: string;
	};
	identity: {
		avatar: string;
		joinedAt: string | null;
		legacyId: number | null;
		level: number;
		name: string;
		steam2: string;
		steam3: string;
		steamId: string;
	};
	plus: {
		active: boolean;
		background: string;
		customTitle: string;
		customTitleColor: string;
		customUrl: string;
		nameColor: string;
		plusUntil: string | null;
		targetHudColor: string;
		trailColor: string;
		trailType: number;
	};
	privacy: {
		privateInventory: boolean;
		privateProfile: boolean;
		tradeSecret: string;
		tradeUrl: string;
	};
	role: string;
}

export interface SessionItem {
	browser: string;
	country: string;
	createdAt: string;
	current: boolean;
	expiresAt: string;
	id: string;
	ip: string;
	lastActiveAt: string;
	mobile: boolean;
	name: string;
	os: string;
}

export interface Connections {
	discord: { accountId: string; linkedAt: string } | null;
	discordEnabled: boolean;
	steam: { linkedAt: string | null; steamId: string | null };
}

export interface ReferralsResponse {
	claimWindowMs: number;
	code: string;
	items: {
		createdAt: string;
		id: string;
		legacyId: number | null;
		user: UserHit | null;
	}[];
	rewardGems: number;
}

export interface ActivityItem {
	actor: UserHit | null;
	createdAt: string;
	id: string;
	payload?: Record<string, unknown> | null;
	refId?: string;
	refType?: string;
	type: string;
}

export interface HomeResponse {
	activities: ActivityItem[];
	/** Public players whose birthday it is now, in their own time zone; a listed viewer comes first in `users` (a private viewer is never listed, see `viewer.birthday`). */
	birthdays: { count: number; users: UserHit[] };
	online: { count: number; users: UserHit[] };
	stats: {
		newUsers: { day: number; month: number; week: number };
		totalUsers: number;
		webUsers: { day: number; month: number; week: number };
	};
	/** Who holds a title right now (public profiles only), highest priority first. */
	titles?: HomeTitleHolder[];
	viewer: {
		/** True while it is the viewer's own birthday (also with a private profile). */
		birthday: boolean;
		needsSetup: boolean;
		plus: boolean;
		staff: boolean;
	} | null;
}

export interface SearchSection {
	items: {
		description?: string;
		href: string;
		id: string;
		image?: string;
		/** Players: the name tags they wear (`title` is the bare name). */
		tags?: NameTags | null;
		title: string;
	}[];
	key: string;
	title: string;
}

export interface BanStatus {
	/** The player's latest ban appeal (only with a ban token). */
	appeal?: { number: number; status: number; statusLabel: string } | null;
	ban: {
		createdAt: string;
		expiresAt: string | null;
		id: string;
		permanent: boolean;
		reason: string | null;
	} | null;
	banned: boolean;
}
