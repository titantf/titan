/**
 * Events API contracts (`/api/events/*`: events calendar, Townhall calendar
 * posts, daily raids), shared by the server, web and native. Dates are ISO
 * strings on the wire. Every mutation takes an `Idempotency-Key` header.
 */

import type { AgentTagsLeft } from "./agent-tags";
import type { RewardView } from "./challenges";
import type {
	EventCampaignForEdit,
	EventCampaignInput,
} from "./event-campaign";
import type { FlairLoadout } from "./flair-catalog";
import type { PostGuild } from "./guild-social";
import type { NameTags } from "./name-tags";
import type { PageResult } from "./pagination";
import type { PlayerContractSummary } from "./player-contracts";

/** Most Workshop contracts one event links. */
export const EVENT_CONTRACTS_MAX = 5;
/** Most co-hosts of one event, besides its main host. */
export const EVENT_CO_HOSTS_MAX = 4;

/** Most coming events of one guild for its members alone (#6338). */
export const GUILD_EVENTS_MAX = 20;

export type RsvpResponse = "yes" | "maybe" | "no";
export type RepeatInterval = "none" | "day" | "week" | "month" | "year";

export interface PublicProfile {
	avatar: string;
	/** True while it is this player's birthday. */
	birthday?: boolean;
	/** Equipped flair ids, null when nothing is worn. */
	flair?: FlairLoadout | null;
	/** Career level since the last rebirth. */
	level?: number;
	name: string;
	nameColor: string;
	/** Rebirths so far, for the badge window (#1916). */
	rebirths?: number;
	steamId: string;
	/** The name tags (chosen titles) they wear, shown around the name as on profiles and chat. */
	tags?: NameTags | null;
	userId: string;
}

export interface EventItem {
	allDay: boolean;
	banner: string;
	canRegister: boolean;
	counts: { yes: number; maybe: number; no: number };
	createdAt: string;
	deleted: boolean;
	endAt: string | null;
	excerpt: string;
	/**
	 * The guild whose members alone see it (#6338). Absent: it is for everyone.
	 * Its texts are "" once the guild is disbanded (site staff).
	 */
	guild?: Pick<PostGuild, "color" | "name" | "tag">;
	host: PublicProfile | null;
	id: string;
	legacyId: number | string | null;
	link: string;
	live: boolean;
	myRsvp: RsvpResponse | null;
	parentId: string | null;
	pending: boolean;
	recurring: boolean;
	repeatInterval: RepeatInterval;
	serverIp: string;
	startAt: string;
	tags: string[];
	title: string;
	views: number;
}

export interface LiveAndSoon {
	live: EventItem[];
	now: string;
	soon: EventItem[];
}

export interface EventBoostItem {
	icon: string;
	iconBg: string;
	id: string;
	text: string;
}

export interface ServerStatus {
	connecting: number;
	map: string | null;
	online: boolean;
	players: number;
	slots: number;
}

/** One task of the event's challenge pack, as listed on the event page. */
export interface EventChallengeTask {
	description: string;
	/** The viewer finished it. Absent from an older server. */
	done?: boolean;
	goal: number;
	id: string;
	name: string;
	/** How far the viewer is. Absent from an older server. */
	progress?: number;
	rewards: RewardView[];
	/** Absent: every player who finishes gets the rewards. */
	rewardsLeft?: EventRewardsLeft;
}

/** Items the host gives (#1496): the first `players` who finish get them. */
export interface EventRewardsLeft {
	/** Players who can still earn them. */
	left: number;
	players: number;
}

/** The challenge pack linked to an event, shown on the event page. */
export interface EventChallenge {
	/**
	 * The event's own campaign (#1495): it counts on the event's server only,
	 * and `joined` says that the viewer has it. null or absent: a pack staff
	 * linked to the event.
	 */
	campaign?: { joined: boolean } | null;
	code: string | null;
	description: string;
	expiresAt: string | null;
	id: string;
	/** Its own picture. "" or absent: none. */
	image?: string;
	name: string;
	/** Tasks needed for the pack reward: 0 means all of them. */
	required: number;
	rewards: RewardView[];
	/** Absent: every player who finishes gets the rewards. */
	rewardsLeft?: EventRewardsLeft;
	tasks: EventChallengeTask[];
	unlockAt: string | null;
}

/** After an event: who finished its linked challenge pack. */
export interface EventRecap {
	/** Players who finished the pack in all. */
	finished: number;
	/** The first few to finish, first to finish first. */
	finishers: PublicProfile[];
}

export interface EventDetail {
	/**
	 * The numbered name tags left, null when the event has none (#384). Absent
	 * from an older server.
	 */
	agentTags?: AgentTagsLeft | null;
	boosts: EventBoostItem[];
	challenge: EventChallenge | null;
	/** The players who host it with the main host. Absent from an older server. */
	coHosts?: PublicProfile[];
	/**
	 * The Workshop contracts linked to the event that the viewer may see
	 * (#1148). Absent from an older server.
	 */
	contracts?: PlayerContractSummary[];
	event: EventItem & {
		description: string;
		descriptionHtml: string;
		endsAt: string;
		remarks: string;
		repeatEnd: string | null;
		rootId: string;
		/** Its last change, for staff: sent back with an approval. */
		version?: string;
	};
	/** The newest players who answered Going (the first few, for the avatar stack). */
	going?: PublicProfile[];
	/**
	 * `isHost`: the main host only, not a co-host. On a guild-only event it is
	 * true for every officer and the Guildmaster: they run it together.
	 */
	permissions: { canEdit: boolean; canModerate: boolean; isHost: boolean };
	/** Once the event has ended and it has a challenge pack, else null. */
	recap?: EventRecap | null;
	series: {
		allDay: boolean;
		deleted: boolean;
		endAt: string | null;
		id: string;
		startAt: string;
	}[];
	server: ServerStatus | null;
}

export interface EventFormValues {
	banner: string;
	boosts: { icon: string; iconBg: string; text: string }[];
	/**
	 * The event's own contracts (#1495). null: none, and an edit takes them
	 * off. Left out: an edit keeps what the event has.
	 */
	campaign?: EventCampaignInput | null;
	canRegister: boolean;
	challengeSetId: string | null;
	/** User ids of the co-hosts: players who may edit the event too. */
	coHostIds: string[];
	/** Workshop contracts of the event: the host's own, or any for staff. */
	contractIds: string[];
	description: string;
	endAt: string;
	/** For the maker's guild alone (#6338). It cannot change afterwards. */
	guildOnly?: boolean;
	/**
	 * User id of the host. null: the creator hosts a new event and an edit
	 * keeps the current host. Staff may pick someone else.
	 */
	hostId: string | null;
	link: string;
	repeatEnd: string | null;
	repeatInterval: RepeatInterval;
	serverIp: string;
	startAt: string;
	system: boolean;
	tags: string[];
	/** The zone the times were picked in: a series repeats on its clock. */
	timeZone?: string;
	title: string;
}

export interface EventForEdit extends Omit<EventFormValues, "campaign"> {
	/** Absent from an older server. */
	campaign?: EventCampaignForEdit | null;
	/** The co-hosts, without those whose account is gone. */
	coHosts: PublicProfile[];
	/** Those of `contractIds` the editor may see. */
	contracts: PlayerContractSummary[];
	/** The current host (null when the event is hosted by Titan). */
	host: PublicProfile | null;
	id: string;
	pending: boolean;
}

/** `GET /api/events/mine|participated` (numbered pager). */
export type EventPage = PageResult<EventItem>;

/** A past event of the player, with those of its contracts they may see. */
export interface PastEventContracts {
	/** The event's own contracts (#1495). Absent from an older server. */
	campaign?: EventCampaignForEdit | null;
	contracts: PlayerContractSummary[];
	id: string;
	startAt: string;
	title: string;
}

/** `GET /api/events/mine/contracts`: contracts to copy, newest event first. */
export interface PastEventContractsResult {
	items: PastEventContracts[];
}

/** `GET /api/events/discord?link=`: a Discord event as values of the event form. */
export interface DiscordEventValues {
	/** "" when the Discord event has no picture. */
	banner: string;
	description: string;
	/** null when Discord has no end time (voice and stage events). */
	endAt: string | null;
	/** Where the event is held when that is a page, else the Discord event. */
	link: string;
	/** "host:port" when the event is held on a game server, else "". */
	serverIp: string;
	startAt: string;
	title: string;
}

// `GET /api/events/admin` (the staff list): `StaffEventList` in
// `./staff-events-news`.

/** `POST /api/events` → 201. */
export interface CreateEventResult {
	childCount: number;
	id: string;
	pending: boolean;
}

/** `PATCH /api/events/:id`. */
export interface UpdateEventResult {
	id: string;
	pending: boolean;
}

/** `PUT /api/events/:id/rsvp` body and result. */
export interface RsvpBody {
	response: RsvpResponse | null;
}
export interface RsvpResult {
	counts: { maybe: number; no: number; yes: number };
	response: RsvpResponse | null;
}

/** Moderation (`/delete`, `/restore`, `/approve`): documents changed. */
export interface ModerationResult {
	updated: number;
}

export interface CalendarListItem {
	banner: string;
	id: string;
	pinned: boolean;
	publishedAt: string;
	title: string;
	views: number;
	visible: boolean;
}

export interface CalendarDetail {
	author: PublicProfile | null;
	canEdit: boolean;
	patch: { banner: string; id: string; number: string } | null;
	post: CalendarListItem & {
		content: string;
		contentHtml: string;
		patchId: string | null;
		readingTime: string;
	};
	previous: { id: string; title: string } | null;
}

export interface RaidItem {
	day: string;
	gamemode: string;
	id: string;
	startedAt: string;
}

/** A scheduled raid on one Titan server (#383): an approved event tagged `raid`. */
export interface ScheduledRaidItem {
	/** The server's "host:port" (connect). */
	address: string;
	endsAt: string;
	/** The event id (/events/:id). */
	id: string;
	/** Running now. */
	live: boolean;
	/** The server's name from its last live report, else its address. */
	server: string;
	startsAt: string;
	title: string;
}

export interface RaidsResponse {
	current: RaidItem | null;
	history: RaidItem[];
	pool: string[];
	/** Scheduled raids running now or starting within 7 days, soonest first. */
	scheduled: ScheduledRaidItem[];
}

export interface ChallengeSetOption {
	category: string | null;
	code: string | null;
	description: string | null;
	id: string;
	name: string;
}
