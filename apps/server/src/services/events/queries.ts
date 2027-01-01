// Read side of events: listings (live / starting soon / range / mine /
// participated / admin review) and DTO serialization.

import { isAgentTagsTag } from "@hype/contracts/agent-tags";
import type { EventItem, EventRecap } from "@hype/contracts/events";
import {
	EventBoostModel,
	EventModel,
	EventRegistrationModel,
	type EventRepeatInterval,
	type EventRsvpResponse,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { type PageParams, pageResult } from "@hype/db/lib/pagination";
import { versionOf } from "../../lib/edit-version";
import { previewSource } from "../../lib/sanitize";
import { loadPostGuilds } from "../social/post-guilds";
import {
	type Actor,
	canView,
	type EventLean,
	isStaff,
	mineFilter,
	type PublicProfile,
	profilesFor,
	VISIBLE,
} from "./access";
import { agentTagsLeft } from "./agent-tags";
import { campaignForEdit } from "./campaign";
import { bannersOf } from "./campaign-picture";
import { eventContracts } from "./contracts";
import { foundBy, guildEventAccess, ofGuild, seatOf } from "./guild-viewer";
import { integrations, safely } from "./integrations";
import { permissionsOf } from "./permissions";
import { goingProfiles, packRecap } from "./recap";
import { rsvpMap } from "./rsvp";
import {
	DAY_MS,
	effectiveEnd,
	HOUR_MS,
	isAllDay,
	isLive,
	isStartingSoon,
	overlaps,
} from "./schedule";
import { dateInReview, rootsWithDates } from "./series-review";
import type { ObjectIdT } from "./types";

/** Max events returned by one range query. */
const RANGE_LIMIT = 500;
/** Card description preview length (legacy: 250 chars + "..."). */
const EXCERPT_LENGTH = 250;

/** A Markdown link: only its words stay, not its address. */
const MD_LINK_RE = /\[([^\]\n]*)\]\([^)\n]*\)/g;
const MD_NOISE_RE = /[#*_`>~[\]|]/g;
const WS_RE = /\s+/g;

/** Cheap plain-text preview of markdown (no HTML is ever returned here). */
export function previewText(markdown: string, max = EXCERPT_LENGTH): string {
	const text = previewSource(markdown)
		.replace(/<[^>]*>/g, " ")
		.replace(MD_LINK_RE, "$1")
		.replace(MD_NOISE_RE, "")
		.replace(WS_RE, " ")
		.trim();
	return text.length > max ? `${text.slice(0, max)}...` : text;
}

export interface EventDto {
	allDay: boolean;
	banner: string;
	canRegister: boolean;
	counts: { yes: number; maybe: number; no: number };
	createdAt: string;
	deleted: boolean;
	endAt: string | null;
	excerpt: string;
	guild?: EventItem["guild"];
	host: PublicProfile | null;
	id: string;
	legacyId: number | string | null;
	link: string;
	live: boolean;
	myRsvp: EventRsvpResponse | null;
	parentId: string | null;
	pending: boolean;
	recurring: boolean;
	repeatInterval: EventRepeatInterval;
	serverIp: string;
	startAt: string;
	tags: string[];
	title: string;
	views: number;
}

export function toEventDto(
	e: EventLean,
	profiles: Map<string, PublicProfile>,
	rsvps: Map<string, EventRsvpResponse>,
	now = new Date()
): EventDto {
	return {
		allDay: isAllDay(e),
		banner: e.banner,
		canRegister: e.canRegister,
		counts: {
			maybe: e.rsvpCounts.maybe,
			no: e.rsvpCounts.no,
			yes: e.rsvpCounts.yes,
		},
		createdAt: createdIsoOf(e),
		deleted: e.deleted,
		endAt: e.endAt ? e.endAt.toISOString() : null,
		excerpt: previewText(e.description),
		host: e.hostId ? (profiles.get(String(e.hostId)) ?? null) : null,
		id: String(e._id),
		legacyId: e.legacyId ?? null,
		link: e.link,
		live: isLive(e, now),
		myRsvp: rsvps.get(String(e._id)) ?? null,
		parentId: e.parentId ? String(e.parentId) : null,
		pending: e.pending,
		recurring: e.repeatInterval !== "none" || !!e.parentId,
		repeatInterval: e.repeatInterval,
		serverIp: e.serverIp,
		startAt: e.startAt.toISOString(),
		tags: e.tags,
		title: e.title,
		views: e.views,
	};
}

/** The co-hosts to show, in the order they were added. */
async function coHostProfiles(event: EventLean): Promise<PublicProfile[]> {
	const ids = (event.coHostIds ?? []).map(String);
	if (ids.length === 0) {
		return [];
	}
	const profiles = await profilesFor(ids);
	return ids.flatMap((id) => profiles.get(id) ?? []);
}

async function toDtos(
	events: EventLean[],
	viewer: Actor | null,
	now = new Date()
): Promise<EventDto[]> {
	const [bannerOf, guilds, profiles, rsvps] = await Promise.all([
		bannersOf(events),
		loadPostGuilds(events),
		profilesFor(events.map((e) => e.hostId)),
		rsvpMap(
			viewer?.userId ?? null,
			events.map((e) => e._id)
		),
	]);
	return events.map((e) => ({
		...toEventDto(e, profiles, rsvps, now),
		banner: bannerOf(e),
		// A disbanded guild has no name left; staff still see that it was one.
		...(e.guildOnly
			? {
					guild: guilds.get(String(e.guildId)) ?? {
						color: "",
						name: "",
						tag: "",
					},
				}
			: {}),
	}));
}

/* -------------------------------- listings -------------------------------- */

/** "Live Now" + "Starting Soon" (next hour) sections of the calendar page. */
export async function liveAndSoon(viewer: Actor | null, now = new Date()) {
	const found = foundBy(await seatOf(viewer));
	const [liveCandidates, soonCandidates] = await Promise.all([
		EventModel.find({
			...VISIBLE,
			$and: [found],
			$or: [
				{ endAt: { $gte: now } },
				{ startAt: { $gte: new Date(now.getTime() - DAY_MS) } },
			],
			startAt: { $lte: now },
		})
			.setOptions(WITH_GUILD_ONLY)
			.sort({ _id: -1 })
			.limit(RANGE_LIMIT)
			.lean<EventLean[]>(),
		EventModel.find({
			...VISIBLE,
			$and: [found],
			startAt: { $gte: now, $lte: new Date(now.getTime() + HOUR_MS) },
		})
			.setOptions(WITH_GUILD_ONLY)
			.sort({ startAt: 1 })
			.limit(100)
			.lean<EventLean[]>(),
	]);
	const live = liveCandidates.filter((e) => isLive(e, now));
	const soon = soonCandidates.filter((e) => isStartingSoon(e, now));
	const dtos = await toDtos([...live, ...soon], viewer, now);
	return {
		live: dtos.slice(0, live.length),
		now: now.toISOString(),
		soon: dtos.slice(live.length).map((d) => ({
			...d,
			// Starting Soon cards show the full (plain) description.
			excerpt: previewText(
				soon.find((s) => String(s._id) === d.id)?.description ?? "",
				4000
			),
		})),
	};
}

/**
 * Visible events overlapping [from, to] (clients bucket them per local day for
 * "This Week" and per start date for the quarter tabs). `going` restricts to
 * events the viewer responded to (any response, like legacy), `guild` to those
 * for the members of their guild alone.
 */
export async function eventsInRange(
	viewer: Actor | null,
	from: Date,
	to: Date,
	filter: "all" | "going" | "guild"
) {
	const seat = await seatOf(viewer);
	if (filter === "guild" && !seat) {
		return [];
	}
	const query: Record<string, unknown> = {
		...VISIBLE,
		$and: [filter === "guild" && seat ? ofGuild(seat) : foundBy(seat)],
		$or: [
			{ endAt: { $gte: new Date(from.getTime() - DAY_MS) } },
			{ endAt: null, startAt: { $gte: from } },
		],
		startAt: { $lte: to },
	};
	if (filter === "going") {
		if (!viewer) {
			return [];
		}
		const regs = await EventRegistrationModel.find(
			{ userId: viewer.userId },
			{ eventId: 1 }
		).lean<{ eventId: ObjectIdT }[]>();
		query._id = { $in: regs.map((r) => r.eventId) };
	}
	const events = await EventModel.find(query)
		.setOptions(WITH_GUILD_ONLY)
		.sort({ startAt: 1, _id: 1 })
		.limit(RANGE_LIMIT)
		.lean<EventLean[]>();
	return toDtos(
		events.filter((e) => overlaps(e, from, to)),
		viewer
	);
}

/**
 * Root events the viewer hosts, including pending and deleted ones, and those
 * they co-host. A co-hosted series whose first date is cancelled is listed by a
 * date that stands: they may not open the cancelled one (#6097).
 */
export async function myEvents(viewer: Actor, page: PageParams) {
	const standing = await rootsWithDates({ coHostIds: viewer.userId });
	const filter = {
		$and: [foundBy(await seatOf(viewer))],
		$or: [mineFilter(viewer.userId), { _id: { $in: standing } }],
	};
	const [events, total] = await Promise.all([
		EventModel.find(filter)
			.setOptions(WITH_GUILD_ONLY)
			.sort({ _id: -1 })
			.skip(page.skip)
			.limit(page.limit)
			.lean<EventLean[]>(),
		EventModel.countDocuments(filter).setOptions(WITH_GUILD_ONLY),
	]);
	const shown = await Promise.all(
		events.map((e) => (canView(viewer, e) ? e : dateInReview(e)))
	);
	return pageResult(await toDtos(shown, viewer), total, page);
}

/** Events the viewer RSVP'd to (most recent response first). */
export async function participatedEvents(viewer: Actor, page: PageParams) {
	const regs = await EventRegistrationModel.find(
		{ userId: viewer.userId },
		{ eventId: 1 }
	)
		.sort({ respondedAt: -1, _id: -1 })
		.lean<{ eventId: ObjectIdT }[]>();
	// Removed and pending events leave before the count and the page are made
	// (#3927, #4504).
	const kept = await EventModel.find(
		{
			...VISIBLE,
			...foundBy(await seatOf(viewer)),
			_id: { $in: regs.map((r) => r.eventId) },
		},
		{ _id: 1 },
		WITH_GUILD_ONLY
	).lean<{ _id: ObjectIdT }[]>();
	const keptIds = new Set(kept.map((e) => String(e._id)));
	const ids = regs
		.map((r) => r.eventId)
		.filter((id) => keptIds.has(String(id)));
	const onPage = ids.slice(page.skip, page.skip + page.limit);
	const events = await EventModel.find({
		_id: { $in: onPage },
		...VISIBLE,
	})
		.setOptions(WITH_GUILD_ONLY)
		.lean<EventLean[]>();
	const byId = new Map(events.map((e) => [String(e._id), e]));
	const ordered = onPage
		.map((id) => byId.get(String(id)))
		.filter((e): e is EventLean => !!e);
	return pageResult(await toDtos(ordered, viewer), ids.length, page);
}

// The staff list (GET /api/events/admin) lives in ./staff-list.

/* --------------------------------- detail --------------------------------- */

export async function eventDetail(
	event: EventLean,
	viewer: Actor | null,
	renderMarkdown: (md: string) => string
) {
	const rootId = event.parentId ?? event._id;
	const staff = isStaff(viewer);
	const [dto] = await toDtos([event], viewer);
	const ended = effectiveEnd(event).getTime() < Date.now();
	const setId = event.challengeSetId;
	const agentTags = event.tags.some(isAgentTagsTag)
		? safely(() => agentTagsLeft(rootId), null)
		: null;
	const [boosts, series, challenge, contracts, server, going, recap, coHosts] =
		await Promise.all([
			// Children inherit the root's bonuses.
			EventBoostModel.find({ eventId: { $in: [event._id, rootId] } })
				.sort({ _id: 1 })
				.lean(),
			EventModel.find({
				_id: { $ne: event._id },
				$or: [{ _id: rootId }, { parentId: rootId }],
				...(staff ? {} : { deleted: false }),
			})
				.sort({ startAt: 1 })
				.limit(400)
				.select({ _id: 1, deleted: 1, endAt: 1, startAt: 1 })
				.lean<Pick<EventLean, "_id" | "deleted" | "endAt" | "startAt">[]>(),
			event.challengeSetId
				? safely(
						() =>
							integrations().challengeSet(
								String(event.challengeSetId),
								viewer?.userId
							),
						null
					)
				: Promise.resolve(null),
			safely(() => eventContracts(event.contractIds, viewer), []),
			event.serverIp
				? safely(() => integrations().serverStatus(event.serverIp), null)
				: Promise.resolve(null),
			event.canRegister ? safely(() => goingProfiles(event._id), []) : [],
			// The recap: who finished the pack, once the event is over.
			ended && setId
				? safely<EventRecap | null>(() => packRecap(setId), null)
				: null,
			safely(() => coHostProfiles(event), []),
		]);
	const access = event.guildOnly
		? guildEventAccess(event, viewer, await seatOf(viewer))
		: null;
	const permissions = permissionsOf(event, viewer, access);
	return {
		agentTags: await agentTags,
		boosts: boosts.map((b) => ({
			icon: b.icon,
			iconBg: b.iconBg,
			id: String(b._id),
			text: b.text,
		})),
		challenge,
		coHosts,
		contracts,
		event: {
			...(dto as EventDto),
			// Staff outside the guild read it and cannot answer.
			canRegister: event.canRegister && (access?.member ?? true),
			description: event.description,
			descriptionHtml: renderMarkdown(event.description),
			endsAt: effectiveEnd(event).toISOString(),
			// Rejection reason is shown to the host and staff only.
			remarks: staff || permissions.isHost ? event.remarks : "",
			repeatEnd: event.repeatEnd ? event.repeatEnd.toISOString() : null,
			rootId: String(rootId),
			...(permissions.canModerate
				? { version: versionOf(event) ?? undefined }
				: {}),
		},
		going,
		permissions,
		recap: recap && recap.finished > 0 ? recap : null,
		series: series.map((s) => ({
			allDay: isAllDay(s),
			deleted: s.deleted,
			endAt: s.endAt ? s.endAt.toISOString() : null,
			id: String(s._id),
			startAt: s.startAt.toISOString(),
		})),
		server,
	};
}

/** Data needed to pre-fill the edit form (series root), with its host. */
export async function eventForEdit(root: EventLean, editor: Actor) {
	const [boosts, campaign, profiles, contracts, coHosts] = await Promise.all([
		EventBoostModel.find({ eventId: root._id }).sort({ _id: 1 }).lean(),
		campaignForEdit(root, editor),
		profilesFor([root.hostId]),
		eventContracts(root.contractIds, editor, true),
		coHostProfiles(root),
	]);
	const hostId = root.hostId ? String(root.hostId) : null;
	return {
		banner: root.banner,
		boosts: boosts.map((b) => ({
			icon: b.icon,
			iconBg: b.iconBg,
			text: b.text,
		})),
		campaign,
		canRegister: root.canRegister,
		// Its own pack is `campaign`; this one is a pack staff linked.
		challengeSetId:
			root.challengeSetId && !campaign ? String(root.challengeSetId) : null,
		coHostIds: (root.coHostIds ?? []).map(String),
		coHosts,
		contractIds: (root.contractIds ?? []).map(String),
		contracts,
		description: root.description,
		endAt: (root.endAt ?? root.startAt).toISOString(),
		guildOnly: Boolean(root.guildOnly),
		host: hostId ? (profiles.get(hostId) ?? null) : null,
		hostId,
		id: String(root._id),
		link: root.link,
		pending: root.pending,
		repeatEnd: root.repeatEnd ? root.repeatEnd.toISOString() : null,
		repeatInterval: root.repeatInterval,
		serverIp: root.serverIp,
		startAt: root.startAt.toISOString(),
		system: !root.hostId,
		tags: root.tags,
		timeZone: root.timeZone || undefined,
		title: root.title,
	};
}
