// The form of an update without its markup (#1962): starting values, the
// checks the fields show, and the request body. Staff type dates on their own
// clock; they are `datetime-local` strings read in `zone`. Unit-tested.
import type {
	StaffUpdateInput,
	StaffUpdateRow,
	StaffUpdateType,
} from "@hype/contracts/staff-updates";
import type { UpdateType } from "@hype/contracts/updates-limits";

import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { shiftInput, typedInstant } from "@/lib/zoned-input";

export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export interface UpdateFormValues {
	body: string;
	cover: string;
	/** `YYYY-MM-DDTHH:mm` in `zone`; read only while `dated`. */
	date: string;
	/** Off: it goes out when it is saved (one that is out keeps its date). */
	dated: boolean;
	discord: boolean;
	/** Email it to the players who turned news mail on. */
	email: boolean;
	/** Show it in game. */
	game: boolean;
	/** `YYYY-MM-DDTHH:mm` in `zone`; read only while `game`. */
	gameUntil: string;
	hidden: boolean;
	launcher: boolean;
	link: string;
	site: boolean;
	summary: string;
	title: string;
	type: StaffUpdateType;
	/** The zone the dates are typed in, fixed while the form is open. */
	zone: string;
}

/** Field ids of the form (the error of a field is keyed by its id). */
export const UPDATE_FIELD = {
	body: "update-body",
	cover: "update-cover",
	date: "update-date",
	dated: "update-dated",
	discord: "update-discord",
	email: "update-email",
	game: "update-game",
	gameUntil: "update-game-until",
	hidden: "update-hidden",
	launcher: "update-launcher",
	link: "update-link",
	site: "update-site",
	summary: "update-summary",
	title: "update-title",
	type: "update-type",
} as const;

export const TYPE_OPTIONS: { label: string; value: StaffUpdateType }[] = [
	{ label: "New", value: "new" },
	{ label: "Fix", value: "fix" },
	{ label: "Promo", value: "promo" },
	{ label: "No label", value: "update" },
];

/** The label the form shows; the kinds of the old posts have none. */
const formType = (type: UpdateType): StaffUpdateType =>
	TYPE_OPTIONS.find(({ value }) => value === type)?.value ?? "update";

/** A new one: on the site, in the launcher, and in game for a week. */
export function blankUpdate(
	now: Date = new Date(),
	zone: string = viewerZone()
): UpdateFormValues {
	const date = toViewerInput(now, zone);
	return {
		body: "",
		cover: "",
		date,
		dated: false,
		discord: false,
		email: false,
		game: true,
		gameUntil: shiftInput(date, WEEK_MS),
		hidden: false,
		launcher: true,
		link: "",
		site: true,
		summary: "",
		title: "",
		type: "new",
		zone,
	};
}

/**
 * Editing keeps everything as it is stored. A scheduled one keeps its date,
 * and so does an old post staff show again; a draft goes out now.
 */
export function updateFromRow(
	row: StaffUpdateRow,
	now: Date = new Date(),
	zone: string = viewerZone()
): UpdateFormValues {
	return {
		body: row.body,
		cover: row.cover,
		date: toViewerInput(row.date, zone),
		dated:
			row.state === "scheduled" ||
			(row.state === "hidden" &&
				(row.source !== "titan" || new Date(row.date) > now)),
		discord: row.discord,
		email: row.email,
		game: row.gameUntil !== null,
		gameUntil: row.gameUntil
			? toViewerInput(row.gameUntil, zone)
			: shiftInput(toViewerInput(now, zone), WEEK_MS),
		hidden: row.state === "hidden",
		launcher: row.launcher,
		link: row.link,
		site: row.site,
		summary: row.summary,
		title: row.title,
		type: formType(row.type),
		zone,
	};
}

/**
 * The date changed. While staff have not set the end in game by hand
 * (`follow`), it stays a week after the date.
 */
export function moveDate(
	values: UpdateFormValues,
	date: string,
	follow: boolean
): UpdateFormValues {
	return follow && fromViewerInput(date, values.zone)
		? { ...values, date, gameUntil: shiftInput(date, WEEK_MS) }
		: { ...values, date };
}

const COVER_RE = /^(?:https:\/\/|\/(?!\/))\S+$/u;

const isWebLink = (link: string): boolean => {
	try {
		return ["http:", "https:"].includes(new URL(link).protocol);
	} catch {
		return false;
	}
};

function gameUntilError(values: UpdateFormValues, now: Date): string | null {
	if (!values.game) {
		return null;
	}
	const until = fromViewerInput(values.gameUntil, values.zone);
	if (!until) {
		return "Enter the date and time it leaves the game.";
	}
	const date = values.dated ? fromViewerInput(values.date, values.zone) : null;
	const start = Math.max(now.getTime(), date ? Date.parse(date) : 0);
	return Date.parse(until) <= start
		? "It must leave the game later than it goes out."
		: null;
}

/**
 * What is wrong with the values, keyed by field id (null = fine). Fields that
 * are empty but required catch that themselves.
 */
export function updateFormErrors(
	values: UpdateFormValues,
	now: Date = new Date()
): Record<string, string | null> {
	const cover = values.cover.trim();
	const link = values.link.trim();
	const shown =
		values.site ||
		values.game ||
		values.launcher ||
		values.discord ||
		values.email;
	return {
		[UPDATE_FIELD.cover]:
			cover && !COVER_RE.test(cover)
				? "Use a full https:// address, or leave it empty."
				: null,
		[UPDATE_FIELD.date]:
			values.dated && !fromViewerInput(values.date, values.zone)
				? "Enter the date and time it goes out."
				: null,
		[UPDATE_FIELD.gameUntil]: gameUntilError(values, now),
		[UPDATE_FIELD.link]:
			link && !isWebLink(link)
				? "Use a full https:// link, or leave it empty."
				: null,
		[UPDATE_FIELD.site]:
			shown || values.hidden ? null : "Switch on at least one place.",
		[UPDATE_FIELD.summary]: values.summary.trim()
			? null
			: "Say it in one short line. The game shows this line.",
		[UPDATE_FIELD.title]: values.title.trim() ? null : "Give it a title.",
	};
}

/**
 * The request body, or null while a date is missing or invalid. `stored` is
 * the update being edited: a date staff did not touch goes back unchanged,
 * and so does the kind of an old post. Its version goes along, so the save is
 * refused when somebody changed the update in between.
 */
export function updateInput(
	values: UpdateFormValues,
	stored?: Pick<StaffUpdateRow, "date" | "gameUntil" | "type" | "version">
): StaffUpdateInput | null {
	const date = values.dated
		? typedInstant(values.date, values.zone, stored?.date)
		: null;
	const gameUntil = values.game
		? typedInstant(values.gameUntil, values.zone, stored?.gameUntil)
		: null;
	if ((values.dated && !date) || (values.game && !gameUntil)) {
		return null;
	}
	const input: StaffUpdateInput = {
		body: values.body,
		cover: values.cover.trim(),
		date,
		discord: values.discord,
		email: values.email,
		gameUntil,
		hidden: values.hidden,
		launcher: values.launcher,
		link: values.link.trim(),
		site: values.site,
		summary: values.summary.trim(),
		title: values.title.trim(),
		...(stored ? { version: stored.version } : {}),
	};
	return stored && formType(stored.type) === values.type
		? input
		: { ...input, type: values.type };
}

/** Where players see it, for the list: "Site", "Game", "Launcher", "Discord", "Email". */
export function shownOn(
	row: Pick<
		StaffUpdateRow,
		| "discord"
		| "discordAt"
		| "email"
		| "emailAt"
		| "gameUntil"
		| "launcher"
		| "site"
		| "state"
	>
): string[] {
	if (row.state === "hidden") {
		return [];
	}
	return [
		row.site ? "Site" : "",
		row.gameUntil ? "Game" : "",
		row.launcher ? "Launcher" : "",
		row.discord || row.discordAt ? "Discord" : "",
		row.email || row.emailAt ? "Email" : "",
	].filter(Boolean);
}
