// The in-game menu of the calendar (titantf/titan#1954): what is on now and
// next (community and seasonal events), one page per event with its sign-up,
// and the announcements of /calendar, which have no start or end.
import { formatLeft } from "@hype/contracts/guilds-week";
import { type EventRsvpResponse, ProfileModel } from "@hype/db";

import { notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import type { Actor, EventLean } from "../../events/access";
import { calendarDetail, listCalendar } from "../../events/calendar";
import { loadViewable } from "../../events/guild-viewer";
import { eventsInRange, previewText } from "../../events/queries";
import { rsvpMap, setRsvp } from "../../events/rsvp";
import { DAY_MS, effectiveEnd, HOUR_MS } from "../../events/schedule";
import { listSeasonalEvents } from "../../events/seasonal";
import { EVENT_REMINDER_LEAD_MS } from "../../push/alerts";
import { gameZone } from "../core/zone";
import { stripGameMarkup } from "../players-chat/util";
import { fitText, MENU_WIDTH } from "./screen";
import type {
	MenuAct,
	MenuPlayer,
	MenuRow,
	MenuScreen,
	PlayerMenu,
} from "./types";

const MINUTE_MS = 60_000;
/** How far ahead the menu looks: the website shows a quarter at a time. */
const AHEAD_MS = 90 * DAY_MS;
const EVENTS_MAX = 40;
const NEWS_MAX = 10;
const EXCERPT_MAX = 440;
/** Longest name that fits in a title after "Calendar -> ". */
const NAME_IN_TITLE = 36;
/** The limit of PUT /api/events/:id/rsvp, in the same bucket. */
const RSVP_PER_MINUTE = 30;

const NEWS = "news";
const NEWS_SITE = "/calendar";
const EVENTS_SITE = "/events";
const SEASONAL_SITE = "/events/seasonal";
/** "e:" an event, "n:" an announcement, "s:" a seasonal event. */
const PAGE = /^([ens]):([a-f0-9]{24})$/u;

const ANSWERS = new Map<string, EventRsvpResponse | null>([
	["rsvp:yes", "yes"],
	["rsvp:maybe", "maybe"],
	["rsvp:no", "no"],
	["rsvp:none", null],
]);

const ANSWER_ROWS: { answer: EventRsvpResponse; text: string }[] = [
	{ answer: "yes", text: "I am going" },
	{ answer: "maybe", text: "I am interested" },
	{ answer: "no", text: "I can not go" },
];

const ANSWERED: Record<EventRsvpResponse, string> = {
	maybe: "You are interested.",
	no: "You can not go.",
	yes: "You are going.",
};

const REMINDER = `You get a reminder on titan.tf ${EVENT_REMINDER_LEAD_MS / MINUTE_MS} minutes before it starts.`;

interface Times {
	endsAt: Date;
	startsAt: Date;
}

interface Entry extends Times {
	page: string;
	title: string;
}

const viewerOf = ({ steamId, userId }: MenuPlayer): Actor => ({
	role: "user",
	steamId,
	userId: String(userId),
});

/** The zone the player picked on the website, else UTC, as `!today` has it. */
async function zoneOf({ userId }: MenuPlayer): Promise<string> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ "settings.timezone": 1 }
	).lean();
	return gameZone(profile?.settings?.timezone).name;
}

/** "2 Jan" in `timeZone`, with the year when that could be another one. */
const dayOf = (at: Date, now: Date, timeZone: string): string =>
	at.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		timeZone,
		year:
			Math.abs(at.getTime() - now.getTime()) > 300 * DAY_MS
				? "numeric"
				: undefined,
	});

/** The last day of something: an end at midnight belongs to the day before. */
const lastDayOf = (end: Date, now: Date, zone: string): string =>
	dayOf(new Date(end.getTime() - 1), now, zone);

/** One unit, so that a row keeps room for the name: "3 h", "12 min". */
const roughLeft = (ms: number): string =>
	ms >= HOUR_MS
		? `${Math.floor(ms / HOUR_MS)} h`
		: formatLeft(Math.max(ms, MINUTE_MS));

/** At the end of a row: "in 3 h", "2 Jan", "2 h left" or "until 2 Jan". */
function shortWhen(
	{ endsAt, startsAt }: Times,
	now: Date,
	zone: string
): string {
	const wait = startsAt.getTime() - now.getTime();
	if (wait > 0) {
		return wait > DAY_MS ? dayOf(startsAt, now, zone) : `in ${roughLeft(wait)}`;
	}
	const left = endsAt.getTime() - now.getTime();
	return left > DAY_MS
		? `until ${lastDayOf(endsAt, now, zone)}`
		: `${roughLeft(left)} left`;
}

const isOver = ({ endsAt }: Times, now: Date): boolean => endsAt <= now;

/** The first line of an event's page. */
function longWhen(times: Times, now: Date, zone: string): string {
	const { endsAt, startsAt } = times;
	const wait = startsAt.getTime() - now.getTime();
	if (wait > 0) {
		const day = wait > DAY_MS ? `on ${dayOf(startsAt, now, zone)}, ` : "";
		const length = endsAt.getTime() - startsAt.getTime();
		const lasts = length > 0 ? ` Lasts ${formatLeft(length)}.` : "";
		return `Starts ${day}in ${formatLeft(Math.max(wait, MINUTE_MS))}.${lasts}`;
	}
	if (isOver(times, now)) {
		return "This event is over.";
	}
	const left = endsAt.getTime() - now.getTime();
	const day = left > DAY_MS ? `on ${lastDayOf(endsAt, now, zone)}, ` : "";
	return `On now. Ends ${day}in ${formatLeft(Math.max(left, MINUTE_MS))}.`;
}

/** The name is cut, never what stands behind it. */
function namedRow(page: string, name: string, info: string): MenuRow {
	const end = ` (${info})`;
	return {
		id: page,
		kind: "page",
		text: `${fitText(stripGameMarkup(name), MENU_WIDTH - end.length)}${end}`,
	};
}

/** A page below the first one; a name too long for the title is in the text. */
function named(name: string, parts: string[]) {
	const full = stripGameMarkup(name);
	return {
		text: [...full].length > NAME_IN_TITLE ? [full, ...parts] : parts,
		title: `Calendar -> ${full}`,
	};
}

/** Public events and those of the player's guild; a series shows only its current or next one. */
async function communityEntries(viewer: Actor, now: Date): Promise<Entry[]> {
	const until = new Date(now.getTime() + AHEAD_MS);
	const events = await eventsInRange(viewer, now, until, "all");
	const series = new Set<string>();
	return events.flatMap((event) => {
		const root = event.parentId ?? event.id;
		if (series.has(root)) {
			return [];
		}
		series.add(root);
		const startsAt = new Date(event.startAt);
		const endAt = event.endAt ? new Date(event.endAt) : null;
		return [
			{
				endsAt: effectiveEnd({ endAt, startAt: startsAt }),
				page: `e:${event.id}`,
				startsAt,
				title: event.guild ? `Guild: ${event.title}` : event.title,
			},
		];
	});
}

async function seasonalEntries(now: Date): Promise<Entry[]> {
	const events = await listSeasonalEvents(now);
	const until = now.getTime() + AHEAD_MS;
	return events
		.filter((event) => event.status !== "past")
		.map((event) => ({
			endsAt: new Date(event.endsAt),
			page: `s:${event.id}`,
			startsAt: new Date(event.startsAt),
			title: event.title,
		}))
		.filter((entry) => entry.startsAt.getTime() <= until);
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const now = new Date();
	const [community, seasonal, news, zone] = await Promise.all([
		communityEntries(viewerOf(player), now),
		seasonalEntries(now),
		listCalendar(null, false, { limit: 1 }),
		zoneOf(player),
	]);
	const rows = [...seasonal, ...community]
		.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
		.slice(0, EVENTS_MAX)
		.map((entry) =>
			namedRow(entry.page, entry.title, shortWhen(entry, now, zone))
		);
	const last = rows.at(-1);
	if (last) {
		last.gap = true;
	}
	return {
		rows:
			news.items.length > 0
				? [...rows, { id: NEWS, kind: "page", text: "Announcements" }]
				: rows,
		site: EVENTS_SITE,
		text: last ? [] : ["No events are planned right now."],
		title: "Calendar",
	};
}

/**
 * What everybody may see, and the events of the player's guild: hosts find
 * their hidden events on the website.
 */
async function openEvent(player: MenuPlayer, id: string): Promise<EventLean> {
	const event = await loadViewable(id, viewerOf(player));
	if (!event || event.deleted || event.pending) {
		throw notFound("This event is no longer there");
	}
	return event;
}

const timesOf = (event: EventLean): Times => ({
	endsAt: effectiveEnd(event),
	startsAt: event.startAt,
});

/** The reminder goes to who is going or interested, once. */
const reminderOf = ({ startAt }: EventLean, now: Date): string =>
	startAt.getTime() - now.getTime() > EVENT_REMINDER_LEAD_MS
		? ` ${REMINDER}`
		: "";

const answerText = (
	event: EventLean,
	answer: EventRsvpResponse,
	now: Date
): string =>
	`${ANSWERED[answer]}${answer === "no" ? "" : reminderOf(event, now)}`;

function signUpText(
	event: EventLean,
	answer: EventRsvpResponse | null,
	now: Date
): string {
	if (!event.canRegister) {
		return "No sign-up needed.";
	}
	if (answer) {
		return answerText(event, answer, now);
	}
	const reminder = reminderOf(event, now);
	return reminder ? `Going or interested?${reminder}` : "";
}

function signUpRows(answer: EventRsvpResponse | null): MenuRow[] {
	const rows: MenuRow[] = ANSWER_ROWS.filter(
		(row) => row.answer !== answer
	).map((row) => ({ id: `rsvp:${row.answer}`, kind: "act", text: row.text }));
	return answer
		? [...rows, { id: "rsvp:none", kind: "act", text: "Take back your answer" }]
		: rows;
}

async function eventPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const now = new Date();
	const event = await openEvent(player, id);
	const [answers, zone] = await Promise.all([
		rsvpMap(String(player.userId), [event._id]),
		zoneOf(player),
	]);
	const answer = answers.get(id) ?? null;
	const times = timesOf(event);
	const over = isOver(times, now);
	return {
		...named(event.title, [
			longWhen(times, now, zone),
			event.guildOnly ? "Only your guild sees this event." : "",
			over ? "" : signUpText(event, answer, now),
			event.serverIp && !over ? `Server: ${event.serverIp}` : "",
			previewText(event.description, EXCERPT_MAX),
		]),
		rows: event.canRegister && !over ? signUpRows(answer) : [],
		site: `${EVENTS_SITE}/${id}`,
	};
}

async function seasonalPage(
	player: MenuPlayer,
	id: string
): Promise<MenuScreen> {
	const now = new Date();
	const [events, zone] = await Promise.all([
		listSeasonalEvents(now),
		zoneOf(player),
	]);
	const event = events.find((one) => one.id === id);
	if (!event) {
		throw notFound("This event is no longer there");
	}
	const times = {
		endsAt: new Date(event.endsAt),
		startsAt: new Date(event.startsAt),
	};
	return {
		...named(event.title, [
			longWhen(times, now, zone),
			event.summary,
			event.rewards.length > 0 ? `Rewards: ${event.rewards.join(", ")}` : "",
		]),
		// The game opens pages of titan.tf only, with an address of up to 63.
		rows: event.links
			.filter(
				({ href }) =>
					href.startsWith("/") && href !== SEASONAL_SITE && href.length <= 63
			)
			.map(({ href, label }) => ({ id: href, kind: "site", text: label })),
		site: SEASONAL_SITE,
	};
}

async function newsPage(player: MenuPlayer): Promise<MenuScreen> {
	const now = new Date();
	const [{ items }, zone] = await Promise.all([
		listCalendar(null, false, { limit: NEWS_MAX }),
		zoneOf(player),
	]);
	return {
		rows: items.map(({ id, publishedAt, title }) =>
			namedRow(`n:${id}`, title, dayOf(new Date(publishedAt), now, zone))
		),
		site: NEWS_SITE,
		text: items.length > 0 ? [] : ["No announcements yet."],
		title: "Calendar -> Announcements",
	};
}

/** Counts the player as a viewer, as its page on the website does. */
async function postPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const detail = await calendarDetail(id, viewerOf(player), (text) => text);
	if (!detail) {
		throw notFound("This announcement is no longer there");
	}
	const { content, publishedAt, title } = detail.post;
	const zone = await zoneOf(player);
	return {
		...named(title, [
			`Posted on ${dayOf(new Date(publishedAt), new Date(), zone)}.`,
			previewText(content, EXCERPT_MAX),
		]),
		rows: [],
		site: `${NEWS_SITE}/${id}`,
	};
}

function screen(player: MenuPlayer, page: string): Promise<MenuScreen> {
	if (page === "") {
		return firstPage(player);
	}
	if (page === NEWS) {
		return newsPage(player);
	}
	const [, kind, id] = PAGE.exec(page) ?? [];
	if (!id) {
		throw notFound();
	}
	if (kind === "e") {
		return eventPage(player, id);
	}
	return kind === "s" ? seasonalPage(player, id) : postPage(player, id);
}

async function act(
	player: MenuPlayer,
	{ action, page }: MenuAct
): Promise<{ message: string }> {
	const answer = ANSWERS.get(action);
	const [, kind, id] = PAGE.exec(page) ?? [];
	if (answer === undefined || kind !== "e" || !id) {
		throw notFound("That is no longer there");
	}
	const viewer = viewerOf(player);
	const { count } = await hitMongo(`events.rsvp:u:${viewer.userId}`, MINUTE_MS);
	if (count > RSVP_PER_MINUTE) {
		throw tooManyRequests("Too many answers. Try again in a minute");
	}
	const event = await openEvent(player, id);
	await setRsvp(viewer, id, answer);
	const name = fitText(stripGameMarkup(event.title), 60);
	const done = answer
		? answerText(event, answer, new Date())
		: "Your answer is taken back.";
	return { message: `${name}: ${done}` };
}

export const calendarMenu: PlayerMenu = { act, screen };
