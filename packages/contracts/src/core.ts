// Response shapes of the core API (apps/server/src/routes/core*.ts), shared
// by web, native and the extension. The server builds these with explicit DTO
// mappers (`services/core/dto.ts`): ids are strings, never `_id` / `__v`.
import type { AgeStatus } from "./age";
import type { AvatarClass } from "./avatar-choice";
import type { FlairLoadout } from "./flair-catalog";
import type { ContributorTitleMode } from "./linked-accounts";
import type { NameTags } from "./name-tags";
import type { ContributorMark } from "./player-marks";
import type { SavedStaffAccess } from "./staff-access";
import type { HomeTitleHolder } from "./titles";
import type { TitleRef } from "./titles-catalog";
import type { MeTwoStep } from "./two-step";
import type { WardrobeLoadout } from "./wardrobe-catalog";
import type { MeWelcomeBoost } from "./welcome-boost";

export interface Balances {
	/** Integer cents. Format with `formatCredits`. */
	credits: number;
	gems: number;
	luckycoins: number;
	/** Reward tickets (#1827). */
	tickets: number;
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
/** Ids kept per account: the newest, as a badge shows for 30 days only. */
export const SEEN_BADGES_MAX = 600;

/** `PUT /api/core/seen-badges` body. */
export interface SeenBadgesInput {
	ids: string[];
}

/** `PUT /api/core/seen-badges` answer: the account's full list after the write. */
export interface SeenBadgesResponse {
	seenBadges: string[];
}

/** `Me.playing`: the server a signed-in player is in a game on (#758). */
export interface MePlaying {
	/** The server's address (`host:port`), as the server list has it. */
	address: string;
	/** Two-letter region prefix of the name ("SG"). */
	country: string;
	/** The server's name without the region prefix. */
	server: string;
}

/**
 * `GET /api/core/me/game` (#1319): where the signed-in player's TF2 is, on any
 * server. `menu`: in TF2 and on no server; `unknown`: Steam doesn't show it
 * (private game details, or no answer). Only the player gets this.
 */
export interface MyGame {
	/** `host:port`; null when Steam hides the address, or on no server. */
	address: string | null;
	/** The name of one of our servers; null for any other. */
	server: string | null;
	state: "menu" | "server" | "unknown";
}

/**
 * The ban that locks a signed-in account out of titan.tf, the API and the
 * launcher (#835). While it is set the API answers `403 BANNED` to everything
 * but the account itself, the ban status and the appeal; clients show the ban
 * screen (`/banned`) instead.
 */
export interface MeBan {
	createdAt: string;
	/** Null while permanent. */
	expiresAt: string | null;
	/** Ban ID shown to the player (legacy id when imported). */
	id: string;
	permanent: boolean;
	reason: string;
}

/** Code of the `403` every locked route answers a banned account with. */
export const BANNED_CODE = "BANNED";

/** `Me.avatarDue`: what to draw the player's avatar as. */
export interface MeAvatarDue {
	/** What the figure does (`wornPose`), for the choice that is saved. */
	act: string;
	/** The class the player chose; null when it is no longer known. */
	tfClass: AvatarClass | null;
	/** The worn stance, taunt or animated avatar; empty for the usual pose. */
	wardrobe: WardrobeLoadout;
}

/** `GET /api/core/me` (401 when signed out). */
export interface Me {
	/**
	 * The player's age answers (contracts/age.ts). Absent from an older
	 * server: clients treat that as not confirmed.
	 */
	age?: AgeStatus;
	/**
	 * Set while the player's Titan 3D avatar was not drawn in the stance, taunt
	 * or animated avatar they wear now (#1969): their browser draws it again.
	 */
	avatarDue?: MeAvatarDue;
	balances: Balances;
	/** Set while the account is locked out by a ban (#835); staff never are. */
	ban?: MeBan | null;
	/**
	 * The Contributor mark beside the player's own name (#766), null without
	 * one. Absent from an older server.
	 */
	contributor?: ContributorMark | null;
	/**
	 * The running Double XP cheat code (#264): all XP counts twice until then.
	 * Absent while none runs.
	 */
	doubleXp?: { until: string };
	/**
	 * What the player wears (hat, frame, backdrop...), so their own picture is
	 * the same everywhere (#1604); null without any. Absent from an older server.
	 */
	flair?: FlairLoadout | null;
	/**
	 * Signed in from the game (#1561): pages and everyday actions work, account,
	 * payment and trade actions answer `403 SCOPE` until the player signs in
	 * with Steam. Absent for a normal sign-in.
	 */
	inGame?: boolean;
	/**
	 * The website's language (#223, @hype/contracts/languages); null follows
	 * the browser. Absent from an older server.
	 */
	language?: string | null;
	level: number;
	/** 0 to 1 inside the level. Absent from an older server. */
	levelProgress?: number;
	/**
	 * Inventory items that arrived since the player last looked at them (#226).
	 * Absent from an older server.
	 */
	newItems?: number;
	/**
	 * The game server this player is on right now (#758), from the game
	 * session (the profile's "Playing on" status); null when not in a game.
	 * Absent from an older server.
	 */
	playing?: MePlaying | null;
	plus: boolean;
	profile: MeProfile | null;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	/** "New" badge ids this account has opened, oldest first (`[]` when none). */
	seenBadges: string[];
	/**
	 * May the website show this player an ad (#953): never Titan+ or under 18.
	 * Absent from an older server: clients treat that as no.
	 */
	showAds?: boolean;
	/**
	 * Staff accounts only (#498): lowest role per feature where the owner
	 * changed it, so menus show what the API allows. Absent without changes.
	 */
	staffAccess?: SavedStaffAccess;
	/**
	 * The account's zone ("Asia/Singapore"), null when unset (#960): picked in
	 * settings, or on Auto the last one a browser of theirs reported.
	 */
	timezone?: string | null;
	/** Auto (#1476): the site follows the browser's zone. False: picked by hand. */
	timezoneAuto?: boolean;
	/**
	 * Two-step sign-in, staff accounts only (#484). While staff tools are
	 * closed `user.role` is "user"; the real role is in here.
	 */
	twoStep?: MeTwoStep;
	unreadNotifications: number;
	unviewedNotifications: number;
	user: MeUser;
	/** Extra XP for a new or returning player (#1716). Absent while none runs. */
	welcomeBoost?: MeWelcomeBoost;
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
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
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

/** One thing a notification paid: credits or gems, or an item. */
export interface NotificationReward {
	/** Cents of credits, or gems; null for an item. */
	amount: number | null;
	currency: "credits" | "gems" | null;
	image: string | null;
	itemId: string | null;
	name: string;
	quality: string | null;
	type: string | null;
}

/** What a notification paid (#1779), so it shows as pictures. */
export interface NotificationRewards {
	/** Best first. */
	items: NotificationReward[];
	/** The message without its list of rewards. */
	text: string;
}

export interface CoreNotification {
	/** Who acted; null for system notifications with no sender. */
	actor?: NotificationActor | null;
	category: string;
	createdAt: string;
	href: string | null;
	id: string;
	message: string;
	/** Only on a notification about a party: which one. */
	partyId?: string;
	read: boolean;
	/** Only on a notification that paid something. */
	rewards?: NotificationRewards;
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
		/** The site's language (#223); empty follows the browser. */
		language: string;
		statusText: string;
		timezone: string;
		/** Auto: the zone follows the browser (#1476). False: picked by hand. */
		timezoneAuto: boolean;
		username: string;
	};
	identity: {
		avatar: string;
		joinedAt: string | null;
		legacyId: number | null;
		level: number;
		name: string;
		/** Rebirths so far, for the badge window (#1916). Absent without one. */
		rebirths?: number;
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

/** A linked Discord or GitHub account, as its owner sees it. */
export interface LinkedAccount {
	accountId: string;
	linkedAt: string;
	/** Shown as a chip on the public profile. */
	showOnProfile: boolean;
	/** GitHub login or Discord username, null until known. */
	username: string | null;
}

export interface Connections {
	discord:
		| (LinkedAccount & {
				/** The bot may send direct messages about guild invites. */
				messageMe: boolean;
				/** Their Discord messages show them as their titan player in chat. */
				showInChat: boolean;
		  })
		| null;
	/** Discord linking is set up on this server (else the row is hidden). */
	discordEnabled: boolean;
	github:
		| (LinkedAccount & {
				/** Commits per public titantf repository. */
				contributions: { commits: number; repo: string }[];
				/** Has the badge to wear: from commits, or a contributor level alone. */
				contributor: boolean;
				/** Where a Contributor wears the title (Settings > Connections). */
				contributorTitle: ContributorTitleMode;
				/** Last Contributor check, null before the first one. */
				syncedAt: string | null;
		  })
		| null;
	/** GitHub linking is set up on this server (else the row is hidden). */
	githubEnabled: boolean;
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
	/** It could not be searched just now: what it has is not known. */
	failed?: true;
	items: {
		description?: string;
		href: string;
		id: string;
		image?: string;
		/** Items: the rarity and type, for the item tile (#1621). */
		item?: { quality: string; type: string };
		/** How well its name fits what was typed (./search-rank.ts). */
		score?: number;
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
