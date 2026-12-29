// Words of the advent calendar: what a reward is called and does, the label
// of a door for screen readers, and the one line of the home band. Plain
// TypeScript, so the server band and the client page share it.
import type {
	AdventCalendarView,
	AdventDoor,
	AdventRewardView,
	AdventState,
	AdventViewer,
} from "@hype/contracts/advent";
import {
	ADVENT_PLAY_SECONDS,
	adventMinutes,
} from "@hype/contracts/advent-rules";

import { countLabel, formatCredits } from "@/lib/format";

import { utcDayLabel, utcDayRange } from "../shared/season";
import type { GlyphKind } from "./door-glyphs";

export const PLAY_MINUTES = ADVENT_PLAY_SECONDS / 60;

type CalendarDates = Pick<
	AdventCalendarView,
	"firstDate" | "lastDate" | "phase"
>;

/** The line under the page's title. */
export function calendarIntro(calendar: CalendarDates): string {
	const days = `One door a day, ${utcDayRange(calendar.firstDate, calendar.lastDate)}.`;
	return calendar.phase === "keepsake"
		? `${days} The calendar is over, so no door can be opened now.`
		: `${days} Play ${PLAY_MINUTES} minutes on a Titan server and open the day's door.`;
}

/** The rule about missed doors, in the past tense once the calendar is over. */
export function lateRule(calendar: CalendarDates): string {
	const until = `24:00 UTC on ${utcDayLabel(calendar.lastDate)}`;
	return calendar.phase === "keepsake"
		? `Missed doors could be opened late until ${until}. They stay shut now.`
		: `Missed a door? You can open it late until ${until}, for the same reward but not for your streak. After the first ${PLAY_MINUTES} minutes of a day, every ${PLAY_MINUTES} minutes more opens one missed door.`;
}

/** True when the viewer has the play time to open one missed door late now. */
export const lateReady = (viewer: AdventViewer | null): boolean =>
	viewer !== null &&
	!viewer.banned &&
	viewer.latePlaySeconds >= ADVENT_PLAY_SECONDS;

/**
 * "$10.00 credits", "15 gems", "2 x Rare Chest", "Thin ring (Avatar frame)",
 * "1 month of Titan Plus".
 */
export function rewardText(part: AdventRewardView): string {
	switch (part.kind) {
		case "credits":
			return formatCredits(part.amount, { unit: true });
		case "gems":
			return countLabel(part.amount, "gem");
		case "luckycoins":
			return countLabel(part.amount, "lucky coin");
		case "item":
			return part.quantity > 1 ? `${part.quantity} x ${part.name}` : part.name;
		case "plus":
			return `${countLabel(part.amount, "month")} of Titan+`;
		default:
			return `${part.name} (${part.flairKind})`;
	}
}

export const rewardListText = (parts: readonly AdventRewardView[]): string =>
	parts.map(rewardText).join(", ");

/** One line on what the reward is for. */
export function rewardHelp(part: AdventRewardView): string {
	switch (part.kind) {
		case "credits":
			return "Added to your balance. Spend credits in the shop and on the Market.";
		case "gems":
			return "Added to your balance. Gems buy Titan+ gift passes and EXP packs, or convert to credits.";
		case "luckycoins":
			return "Added to your balance. Lucky coins buy lottery tickets and Break the Safe attempts, and reset with the weekly lottery draw.";
		case "item":
			return part.description || "Added to your inventory.";
		case "plus":
			return "Added to your account at once, on top of any Titan+ time you have left.";
		default:
			return part.blurb || "Yours to keep.";
	}
}

/** The cut-out shown in an opened window: the most special part of the reward. */
export function glyphOf(
	reward: readonly AdventRewardView[] | null
): GlyphKind | null {
	if (!reward || reward.length === 0) {
		return null;
	}
	if (reward.some((p) => p.kind === "plus")) {
		return "plus";
	}
	const item = reward.find((p) => p.kind === "item");
	if (item?.kind === "item") {
		return item.chest ? "chest" : "item";
	}
	if (reward.some((p) => p.kind === "flair")) {
		return "flair";
	}
	const other = reward.find((p) => p.kind !== "credits");
	return other?.kind === "gems" || other?.kind === "luckycoins"
		? other.kind
		: "credits";
}

/**
 * The name of a door's button: number, date, and what state it is in, e.g.
 * "Door 12, 12 December, opened: $10.00 credits".
 */
export function doorLabel(
	door: AdventDoor,
	viewer: { playedTodaySeconds: number } | null
): string {
	const base = `Door ${door.day}, ${utcDayLabel(door.date)}`;
	switch (door.state) {
		case "opened":
			return `${base}, opened: ${rewardListText(door.reward ?? [])}`;
		case "ready":
			return `${base}, today, ready to open`;
		case "today":
			return viewer
				? `${base}, today, ${adventMinutes(viewer.playedTodaySeconds)} of ${PLAY_MINUTES} minutes played`
				: `${base}, today, sign in to open`;
		case "snowed":
			return door.snowReady
				? `${base}, snowed in, ready to dig out`
				: `${base}, snowed in`;
		case "late":
			return `${base}, missed, open late`;
		case "missed":
			// Signed out, nobody knows whether this door was opened.
			return viewer ? `${base}, missed, shut` : `${base}, closed`;
		default:
			return `${base}, not open yet`;
	}
}

/** The home band's line, or null when there is nothing to say today. */
export function bandLine(state: AdventState): string | null {
	const { calendar, viewer } = state;
	if (calendar?.phase !== "open" || viewer?.banned) {
		return null;
	}
	const today = calendar.doors.find((d) => d.day === calendar.today);
	if (!today) {
		const [first] = calendar.doors;
		return first
			? `door 1 opens on ${utcDayLabel(first.date)} at 00:00 UTC`
			: null;
	}
	if (!viewer) {
		return `door ${today.day} is today's. Sign in to open it`;
	}
	if (today.state === "ready") {
		return `door ${today.day} is ready`;
	}
	if (today.state === "today") {
		return `${adventMinutes(viewer.playedTodaySeconds)} of ${PLAY_MINUTES} minutes played today for door ${today.day}`;
	}
	if (calendar.doors.some((d) => d.snowReady)) {
		return "a snowed-in door is ready to dig out";
	}
	const late = calendar.doors.some((d) => d.state === "late");
	if (late && lateReady(viewer)) {
		return "you can open a missed door late now";
	}
	if (late && !calendar.nextDoorAt) {
		return `door ${today.day} is open. Today is the last day to open missed doors late`;
	}
	return calendar.nextDoorAt
		? `door ${today.day} is open. The next door opens at 00:00 UTC`
		: `door ${today.day} is open. That was the last door`;
}
