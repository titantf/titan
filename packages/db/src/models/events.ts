// Work package: events
//
// Community events (calendar of live/upcoming events with RSVPs, comments,
// bonuses and recurring series), the "Townhall" calendar posts, the daily raid
// rotation and the Discord event-report bookkeeping.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { hideGuildOnly } from "./social-post-visibility";

// The community server: roles and activity credits.
export * from "./discord-community";
// The outbox those report jobs (and the site's other Discord feeds) post from.
export * from "./discord-feeds";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Event — legacy `event`.                                                     */
/* A recurring series is a root event (parentId unset) plus child occurrences  */
/* (parentId = root). Publicly visible only when !deleted && !pending.         */
/* -------------------------------------------------------------------------- */

export const EVENT_REPEAT_INTERVALS = [
	"none",
	"day",
	"week",
	"month",
	"year",
] as const;
export type EventRepeatInterval = (typeof EVENT_REPEAT_INTERVALS)[number];

export const EVENT_RSVP_RESPONSES = ["yes", "maybe", "no"] as const;
export type EventRsvpResponse = (typeof EVENT_RSVP_RESPONSES)[number];

const rsvpCountsSchema = new Schema(
	{
		maybe: { default: 0, min: 0, type: Number },
		no: { default: 0, min: 0, type: Number },
		yes: { default: 0, min: 0, type: Number },
	},
	{ _id: false }
);

const eventSchema = new Schema(
	{
		...legacyField, // id
		banner: { default: "", type: String }, // banner (https URL; empty → default background)
		canRegister: { default: false, type: Boolean }, // can_register (RSVP enabled)
		challengeSetId: { ref: "ChallengeSet", type: ObjectId }, // challenge_set_id (0 → unset)
		/** Players who host it with the main host: they may edit it too (#1148). */
		coHostIds: { default: [], type: [{ ref: "User", type: ObjectId }] },
		/** Workshop contracts linked by the host or staff (#1148, new on titan.tf). */
		contractIds: {
			default: [],
			type: [{ ref: "PlayerContract", type: ObjectId }],
		},
		deleted: { default: false, type: Boolean }, // deleted (soft delete / rejected)
		description: { default: "", type: String }, // description (markdown)
		/** End of the event. `endAt == startAt` = all-day event. Unset = legacy end 0 (no end). */
		endAt: { type: Date }, // end
		/** (new, #396) Gems the player paid to create it; 0 = nothing to refund. */
		feeGems: { default: 0, min: 0, type: Number },
		/** (new) Who paid them: the event may get another host later. */
		feePaidBy: { ref: "User", type: ObjectId },
		/** (new) When staff rejected it and the gems went back. */
		feeRefundedAt: { type: Date },
		/** (new, #6338) The guild whose members alone see it, with `guildOnly`. */
		guildId: { ref: "Guild", type: ObjectId },
		guildOnly: { type: Boolean },
		/** Host. Unset = system-hosted event (legacy steamid '0'). */
		hostId: { ref: "User", type: ObjectId }, // steamid → user
		hostSteamId: { type: String }, // steamid (Steam3 → SteamID64), denormalized for display
		link: { default: "", type: String }, // link (http(s) only)
		parentId: { ref: "Event", type: ObjectId }, // parent_id (0 → unset = root/standalone)
		pending: { default: false, type: Boolean }, // pending (awaiting moderator approval)
		remarks: { default: "", type: String }, // remarks (moderator / deletion reason)
		/** (new, #4319) When it was removed; dates removed together share it. */
		removedAt: { type: Date },
		repeatEnd: { type: Date }, // repeat_end (0 → unset)
		repeatInterval: {
			default: "none",
			enum: EVENT_REPEAT_INTERVALS,
			type: String,
		}, // repeat_interval ('0' → none)
		/** (new) When staff last approved, rejected or restored it. */
		reviewedAt: { type: Date },
		/** (new) The staff member who did. */
		reviewedBy: { ref: "User", type: ObjectId },
		/** Denormalized RSVP counters, maintained transactionally with EventRegistration. */
		rsvpCounts: { default: () => ({}), type: rsvpCountsSchema },
		serverIp: { default: "", type: String }, // ip (game server address ip:port)
		startAt: { required: true, type: Date }, // start
		tags: { default: [], type: [String] }, // tags (', ' separated string → array)
		/** (new, #4508) IANA zone the start was picked in: a series repeats on its clock. */
		timeZone: { type: String },
		title: { required: true, trim: true, type: String }, // title
		views: { default: 0, min: 0, type: Number }, // views
	},
	{ collection: "events", timestamps: true } // created → createdAt
);
eventSchema.plugin(legacyPlugin);
// Public listings: visible events by time window.
eventSchema.index({ deleted: 1, pending: 1, startAt: 1 });
eventSchema.index({ deleted: 1, pending: 1, endAt: 1 });
// Series lookups; also the staff list (roots: parentId null) sorted by start,
// soonest or latest first.
eventSchema.index({ parentId: 1, startAt: 1 });
// "My events" and admin review lists.
eventSchema.index({ hostId: 1, parentId: 1, _id: -1 });
eventSchema.index({ coHostIds: 1, parentId: 1, _id: -1 });
eventSchema.index({ parentId: 1, pending: 1, _id: -1 });
// Staff list sorted by newest submitted, and by most "going" RSVPs.
eventSchema.index({ parentId: 1, _id: -1 });
eventSchema.index({ parentId: 1, "rsvpCounts.yes": -1, startAt: 1 });
// The events of one guild for its members alone (#6338).
eventSchema.index(
	{ guildId: 1, startAt: 1 },
	{ partialFilterExpression: { guildOnly: true } }
);
// Guild-only events are left out of every read that does not ask for them
// (WITH_GUILD_ONLY). Whoever asks checks the reader first.
hideGuildOnly(eventSchema);

export const EventModel = defineModel("Event", eventSchema);
/** Named `CommunityEvent` to avoid shadowing the DOM `Event` type. */
export type CommunityEvent = InferSchemaType<typeof eventSchema>;

/* -------------------------------------------------------------------------- */
/* EventBoost — legacy `event_boost` (display-only bonuses of an event).       */
/* Children of a series inherit the root's boosts.                            */
/* -------------------------------------------------------------------------- */
const eventBoostSchema = new Schema(
	{
		...legacyField, // id (if present)
		eventId: { ref: "Event", required: true, type: ObjectId }, // event_id
		icon: { default: "", type: String }, // icon (font-awesome class, e.g. "fas fa-star")
		iconBg: { default: "", type: String }, // icon_bg (css class, e.g. "bg-purple")
		/** (new) XP in percent, or gems a drop (#335); null = the usual event boost. */
		strength: { default: null, type: Number },
		text: { required: true, type: String }, // boost (e.g. "2X Experience Points")
	},
	{ collection: "event_boosts", timestamps: true }
);
eventBoostSchema.plugin(legacyPlugin);
eventBoostSchema.index({ eventId: 1 });

export const EventBoostModel = defineModel("EventBoost", eventBoostSchema);
export type EventBoost = InferSchemaType<typeof eventBoostSchema>;

/* -------------------------------------------------------------------------- */
/* EventComment — legacy `event_comment` (discussion thread, oldest first).    */
/* -------------------------------------------------------------------------- */
const eventCommentSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		createdAt: { default: Date.now, type: Date }, // date
		eventId: { ref: "Event", required: true, type: ObjectId }, // event_id
		message: { required: true, type: String }, // message (markdown)
		steamId: { type: String }, // steamid (SteamID64), denormalized
	},
	{ collection: "event_comments", versionKey: false }
);
eventCommentSchema.plugin(legacyPlugin);
eventCommentSchema.index({ eventId: 1, createdAt: 1, _id: 1 });

export const EventCommentModel = defineModel(
	"EventComment",
	eventCommentSchema
);
export type EventComment = InferSchemaType<typeof eventCommentSchema>;

/* -------------------------------------------------------------------------- */
/* EventRegistration — legacy `event_register` (RSVPs, one per user+event).    */
/* -------------------------------------------------------------------------- */
const eventRegistrationSchema = new Schema(
	{
		eventId: { ref: "Event", required: true, type: ObjectId }, // event_id
		respondedAt: { default: Date.now, type: Date }, // date (last response)
		response: { enum: EVENT_RSVP_RESPONSES, required: true, type: String }, // response
		steamId: { type: String }, // steamid (SteamID64), denormalized
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "event_registrations", timestamps: true }
);
eventRegistrationSchema.index({ eventId: 1, userId: 1 }, { unique: true });
eventRegistrationSchema.index({ userId: 1, respondedAt: -1 });
eventRegistrationSchema.index({ eventId: 1, response: 1 });

export const EventRegistrationModel = defineModel(
	"EventRegistration",
	eventRegistrationSchema
);
export type EventRegistration = InferSchemaType<typeof eventRegistrationSchema>;

/* -------------------------------------------------------------------------- */
/* EventAgentTag — NEW (#384): who got which numbered agent name tag. The rows */
/* stay, so a number is never given out again.                                 */
/* -------------------------------------------------------------------------- */
const eventAgentTagSchema = new Schema(
	{
		/** The event, or the first event of a series: its dates share the tags. */
		eventId: { ref: "Event", required: true, type: ObjectId },
		number: { max: 100, min: 1, required: true, type: Number },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{
		collection: "event_agent_tags",
		timestamps: { createdAt: true, updatedAt: false },
	}
);
// Each number once, and one per player.
eventAgentTagSchema.index({ eventId: 1, number: 1 }, { unique: true });
eventAgentTagSchema.index({ eventId: 1, userId: 1 }, { unique: true });

export const EventAgentTagModel = defineModel(
	"EventAgentTag",
	eventAgentTagSchema
);
export type EventAgentTag = InferSchemaType<typeof eventAgentTagSchema>;

/* -------------------------------------------------------------------------- */
/* EventAnnouncement — NEW: makes the Discord report jobs idempotent.          */
/* One row per (kind, slot); claimed before posting so reruns skip.            */
/* -------------------------------------------------------------------------- */
export const EVENT_ANNOUNCEMENT_KINDS = [
	"live",
	"hourly", // starts in an hour
	"half-hour", // starts in 30 minutes
	"five-minutes", // starts in 5 minutes
	"daily",
	"created",
	"raid",
] as const;

const eventAnnouncementSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		eventIds: { default: [], type: [ObjectId] },
		kind: { enum: EVENT_ANNOUNCEMENT_KINDS, required: true, type: String },
		sent: { default: false, type: Boolean },
		slot: { required: true, type: String }, // a day, an event id, or "<event id>@<start>"
	},
	{ collection: "event_announcements", versionKey: false }
);
eventAnnouncementSchema.index({ kind: 1, slot: 1 }, { unique: true });
// Keep 90 days of bookkeeping.
eventAnnouncementSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: 90 * 86_400 }
);

export const EventAnnouncementModel = defineModel(
	"EventAnnouncement",
	eventAnnouncementSchema
);
export type EventAnnouncement = InferSchemaType<typeof eventAnnouncementSchema>;

/* -------------------------------------------------------------------------- */
/* CalendarPost — legacy `calendar` ("Townhall" calendar posts, blog-like).    */
/* -------------------------------------------------------------------------- */
const calendarPostSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", type: ObjectId }, // steamid → user
		authorSteamId: { type: String }, // steamid (SteamID64), denormalized
		banner: { default: "", type: String }, // banner
		content: { default: "", type: String }, // content (markdown)
		patchId: { ref: "Patch", type: ObjectId }, // patch_id (0 → unset)
		pinned: { default: false, type: Boolean }, // pinned (home page news)
		/** Publication date; bumped to "now" when a hidden post becomes visible. */
		publishedAt: { default: Date.now, type: Date }, // date
		title: { required: true, trim: true, type: String }, // title
		/** Denormalized unique-viewer count (CalendarView rows). */
		views: { default: 0, min: 0, type: Number },
		visible: { default: true, type: Boolean }, // visible
	},
	{ collection: "calendar_posts", timestamps: true }
);
calendarPostSchema.plugin(legacyPlugin);
calendarPostSchema.index({ visible: 1, publishedAt: -1 });
calendarPostSchema.index({ pinned: 1, visible: 1, publishedAt: -1 });

export const CalendarPostModel = defineModel(
	"CalendarPost",
	calendarPostSchema
);
export type CalendarPost = InferSchemaType<typeof calendarPostSchema>;

/* -------------------------------------------------------------------------- */
/* CalendarView — legacy `calendar_view` (one row per viewer per post).        */
/* -------------------------------------------------------------------------- */
const calendarViewSchema = new Schema(
	{
		calendarPostId: { ref: "CalendarPost", required: true, type: ObjectId }, // calendar_id
		createdAt: { default: Date.now, type: Date }, // date
		steamId: { type: String }, // steamid (SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "calendar_views", versionKey: false }
);
calendarViewSchema.index({ calendarPostId: 1, userId: 1 }, { unique: true });

export const CalendarViewModel = defineModel(
	"CalendarView",
	calendarViewSchema
);
export type CalendarView = InferSchemaType<typeof calendarViewSchema>;

/* -------------------------------------------------------------------------- */
/* DailyRaid — legacy `dailyraid` (single row). Now one document per raid so   */
/* history is kept; the current raid is the latest `startedAt`.                */
/* -------------------------------------------------------------------------- */
export const DAILY_RAID_GAMEMODES = [
	"Multi Mod",
	"Dodgeball",
	"Machine Attacks",
	"MvM",
	"MvM x1000",
	"x1000",
] as const;

const dailyRaidSchema = new Schema(
	{
		...legacyField, // id (always 1 in legacy)
		activityId: { ref: "Activity", type: ObjectId }, // feed entry (legacy post type 2)
		/** "YYYY-MM-DD" (UTC) — unique so the daily job is idempotent. */
		day: { required: true, type: String },
		gamemode: { required: true, type: String }, // gamemode
		postId: { ref: "Post", type: ObjectId }, // post (legacy post.id, resolved by migration)
		startedAt: { default: Date.now, type: Date },
	},
	{ collection: "daily_raids", timestamps: true }
);
dailyRaidSchema.plugin(legacyPlugin);
dailyRaidSchema.index({ day: 1 }, { unique: true });
dailyRaidSchema.index({ startedAt: -1 });

export const DailyRaidModel = defineModel("DailyRaid", dailyRaidSchema);
export type DailyRaid = InferSchemaType<typeof dailyRaidSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export const eventsLegacyTableMap = {
	calendar: {
		collection: "calendar_posts",
		fields: {
			banner: "banner",
			content: "content",
			date: "publishedAt", // unix ts → Date
			id: "legacyId",
			patch_id: "patchId", // 0 → unset
			pinned: "pinned",
			steamid: "authorId", // Steam3 → User ObjectId (+ authorSteamId = SteamID64)
			title: "title",
			visible: "visible",
		},
		model: "CalendarPost",
		refs: { patch_id: "Patch", steamid: "User" },
	},
	calendar_view: {
		collection: "calendar_views",
		fields: {
			calendar_id: "calendarPostId",
			date: "createdAt", // unix ts → Date
			steamid: "userId", // Steam3 → User ObjectId (+ steamId = SteamID64)
		},
		model: "CalendarView",
		// CalendarPost.views is recomputed from this collection by the
		// importer's derive phase (packages/migrate/src/rules.ts DERIVE_STEPS).
		refs: { calendar_id: "CalendarPost", steamid: "User" },
	},
	dailyraid: {
		collection: "daily_raids",
		fields: {
			gamemode: "gamemode",
			id: "legacyId",
			post: "postId", // post.id → Post ObjectId (day/startedAt from that post's date, else import date)
		},
		model: "DailyRaid",
		refs: { post: "Post" },
	},
	event: {
		collection: "events",
		fields: {
			banner: "banner",
			can_register: "canRegister",
			challenge_set_id: "challengeSetId", // 0 → unset
			created: "createdAt", // unix ts → Date
			deleted: "deleted",
			description: "description",
			end: "endAt", // unix ts → Date; 0 → unset
			id: "legacyId",
			ip: "serverIp",
			link: "link",
			parent_id: "parentId", // 0 → unset
			pending: "pending",
			remarks: "remarks",
			repeat_end: "repeatEnd", // 0 → unset
			repeat_interval: "repeatInterval", // '0'/0/NULL → "none"; numeric seconds 86400/604800 → day/week
			start: "startAt", // unix ts → Date
			steamid: "hostId", // Steam3 → User ObjectId; '0' → unset (system). Also hostSteamId = SteamID64
			tags: "tags", // ', ' separated → string[] (trimmed, empty removed)
			title: "title",
			views: "views",
		},
		model: "Event",
		refs: {
			challenge_set_id: "ChallengeSet",
			parent_id: "Event",
			steamid: "User",
		},
	},
	event_boost: {
		collection: "event_boosts",
		fields: {
			boost: "text",
			event_id: "eventId",
			icon: "icon",
			icon_bg: "iconBg",
			id: "legacyId",
		},
		model: "EventBoost",
		refs: { event_id: "Event" },
	},
	event_comment: {
		collection: "event_comments",
		fields: {
			date: "createdAt", // unix ts → Date
			event_id: "eventId",
			id: "legacyId",
			message: "message",
			steamid: "authorId", // Steam3 → User ObjectId (+ steamId = SteamID64)
		},
		model: "EventComment",
		refs: { event_id: "Event", steamid: "User" },
	},
	event_register: {
		collection: "event_registrations",
		fields: {
			date: "respondedAt", // unix ts → Date
			event_id: "eventId",
			response: "response",
			steamid: "userId", // Steam3 → User ObjectId (+ steamId = SteamID64)
		},
		model: "EventRegistration",
		// Event.rsvpCounts is recomputed from this collection by the importer's
		// derive phase (packages/migrate/src/rules.ts DERIVE_STEPS).
		refs: { event_id: "Event", steamid: "User" },
	},
} as const;
