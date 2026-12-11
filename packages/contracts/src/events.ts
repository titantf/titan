/**
 * Events API contracts (`/api/events/*`: events calendar, Townhall calendar
 * posts, daily raids), shared by the server, web and native. Dates are ISO
 * strings on the wire. Every mutation takes an `Idempotency-Key` header.
 */
import type { CursorPage, PageResult } from "./pagination";

export type RsvpResponse = "yes" | "maybe" | "no";
export type RepeatInterval = "none" | "day" | "week" | "month" | "year";

export interface PublicProfile {
	avatar: string;
	name: string;
	nameColor: string;
	steamId: string;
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

export interface EventDetail {
	boosts: EventBoostItem[];
	challenge: { code: string | null; id: string; name: string } | null;
	event: EventItem & {
		description: string;
		descriptionHtml: string;
		endsAt: string;
		remarks: string;
		repeatEnd: string | null;
		rootId: string;
	};
	permissions: { canEdit: boolean; canModerate: boolean; isHost: boolean };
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
	canRegister: boolean;
	challengeSetId: string | null;
	description: string;
	endAt: string;
	link: string;
	repeatEnd: string | null;
	repeatInterval: RepeatInterval;
	serverIp: string;
	startAt: string;
	system: boolean;
	tags: string[];
	title: string;
}

export interface EventForEdit extends EventFormValues {
	id: string;
	pending: boolean;
}

export interface EventComment {
	author: PublicProfile | null;
	canDelete: boolean;
	createdAt: string;
	/** Opaque cursor of this comment: poll `?cursor=` with the newest one. */
	cursor: string;
	html: string;
	id: string;
}

/** `GET /api/events/:id/comments?cursor=&limit=` — oldest first. */
export type EventCommentsPage = CursorPage<EventComment>;

/** `GET /api/events/mine|participated` (numbered pager). */
export type EventPage = PageResult<EventItem>;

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

export interface RaidsResponse {
	current: RaidItem | null;
	history: RaidItem[];
	pool: string[];
}

export interface ChallengeSetOption {
	category: string | null;
	code: string | null;
	description: string | null;
	id: string;
	name: string;
}
