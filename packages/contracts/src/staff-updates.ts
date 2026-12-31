/**
 * The staff side of Updates (#1962): one list and one form for everything
 * players read as an update on the site, in game, in the launcher and on
 * Discord. Zod-free: the site imports it.
 */
import type { PageResult } from "./pagination";
import type { UpdateSourceKind, UpdateType } from "./updates-limits";

export const STAFF_UPDATE_TITLE_MAX = 256;
/** The full text (Markdown). */
export const STAFF_UPDATE_BODY_MAX = 40_000;
export const STAFF_UPDATE_LINK_MAX = 500;

/** The labels of the form; `update` is "no label". */
export const STAFF_UPDATE_TYPES = ["new", "fix", "promo", "update"] as const;
export type StaffUpdateType = (typeof STAFF_UPDATE_TYPES)[number];

/** `hidden`: a draft, or taken down. */
export const STAFF_UPDATE_STATES = ["live", "scheduled", "hidden"] as const;
export type StaffUpdateState = (typeof STAFF_UPDATE_STATES)[number];

/** `game`: what the game shows right now. */
export const STAFF_UPDATE_STATUSES = [
	"all",
	"game",
	"scheduled",
	"hidden",
] as const;
export type StaffUpdateStatus = (typeof STAFF_UPDATE_STATUSES)[number];

export type StaffUpdateCounts = Record<StaffUpdateStatus, number>;

/** One row of `GET /api/updates/admin`. */
export interface StaffUpdateRow {
	/** The full text in Markdown; empty when title and summary say it all. */
	body: string;
	/** Picture address, or empty. */
	cover: string;
	createdBy: {
		avatar: string;
		id: string;
		name: string;
		steamId: string;
	} | null;
	date: string;
	/** Post it on Discord, and when that happened. */
	discord: boolean;
	discordAt: string | null;
	/** Email it to players with news mail on, and when they all had it. */
	email: boolean;
	emailAt: string | null;
	/** It shows in game until then; null: not in game (any more). */
	gameUntil: string | null;
	/** Its page on the site. */
	href: string;
	id: string;
	launcher: boolean;
	/** Where "Read more" goes, or empty. */
	link: string;
	site: boolean;
	source: UpdateSourceKind;
	state: StaffUpdateState;
	summary: string;
	title: string;
	type: UpdateType;
	/** When staff last changed it; null: never. An edit sends it back. */
	version: string | null;
}

export interface StaffUpdateList extends PageResult<StaffUpdateRow> {
	/** Updates per status under the current search. */
	counts: StaffUpdateCounts;
}

/** Body of `POST /api/updates/admin` and `PUT /api/updates/admin/:id`. */
export interface StaffUpdateInput {
	body: string;
	cover: string;
	/** When it goes out; null: now (an update that is out keeps its date). */
	date: string | null;
	discord: boolean;
	/** Email it once to the players who turned news mail on. */
	email: boolean;
	/** Show it in game until then; null: not in game. */
	gameUntil: string | null;
	hidden: boolean;
	launcher: boolean;
	link: string;
	site: boolean;
	summary: string;
	title: string;
	/** Left out: the label stays as it is (old posts keep what they were). */
	type?: StaffUpdateType;
	/** An edit: `version` of the row it started from. An older one is refused. */
	version?: string | null;
}
