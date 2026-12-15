import type { AdventDoor, AdventState } from "@hype/contracts/advent";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import {
	bandLine,
	doorLabel,
	PLAY_MINUTES,
} from "@/components/xmas/advent/copy";
import { utcDayLabel, utcDayRange } from "@/components/xmas/shared/season";

/** The calendar this page features, or null when it has nothing to show. */
export function featuredAdvent(state: AdventState | null) {
	const calendar = state?.calendar ?? null;
	if (!calendar || calendar.phase === "keepsake" || state?.viewer?.banned) {
		return null;
	}
	return calendar;
}

/** "1 month" or "12 months" of Titan Plus. */
export const plusMonthsText = (months: number): string =>
	months === 1 ? "1 month" : `${months} months`;

/** "Door 12 is ready", the advent band's line with a capital. */
export function adventLine(state: AdventState): string | null {
	const line = bandLine(state);
	return line ? line.charAt(0).toUpperCase() + line.slice(1) : null;
}

/** What each window colour means, in the order the legend lists them. */
const KEY: readonly { label: string; state: AdventDoor["state"] }[] = [
	{ label: "Opened", state: "opened" },
	{ label: "Today", state: "today" },
	{ label: "Snowed in", state: "snowed" },
	{ label: "Missed", state: "missed" },
	{ label: "Still to come", state: "future" },
];

/** Today's door when it can be opened counts as today in the key. */
const keyState = (door: AdventDoor): AdventDoor["state"] =>
	door.state === "ready" ? "today" : door.state;

/**
 * A row under the hero's buttons that points at the advent calendar while
 * it runs: "Advent calendar: door 12 is ready". Nothing outside the season.
 */
export function LegendsAdventPill({ state }: { state: AdventState | null }) {
	const line = state && featuredAdvent(state) ? adventLine(state) : null;
	if (!line) {
		return null;
	}
	return (
		<Link className="rotl-advent-pill" href={"/advent" as Route}>
			<span aria-hidden="true" className="rotl-advent-pill-mark" />
			<span className="min-w-0">
				<span className="font-bold">Advent calendar:</span> {line}
			</span>
			<ArrowRightIcon aria-hidden="true" className="size-4 shrink-0" />
		</Link>
	);
}

/**
 * The advent calendar on the update page: every door of the season as a
 * lit or dark window, today's line for the viewer, the last door's Titan
 * Plus month and the way in. Read from GET /api/advent, so it shows the
 * real calendar and the viewer's own doors; it renders nothing outside the
 * season (no calendar, or the keepsake days after it).
 */
export function LegendsAdvent({ state }: { state: AdventState | null }) {
	const calendar = featuredAdvent(state);
	if (!(state && calendar)) {
		return null;
	}
	const line = adventLine(state);
	const { viewer } = state;
	const { lastDoorPlusMonths: plus } = calendar;
	const opened = calendar.doors.filter((d) => d.state === "opened").length;
	return (
		<section
			aria-labelledby="rotl-advent-title"
			className="rotl-advent"
			id="advent"
		>
			<div className="rotl-advent-inner">
				<div className="rotl-advent-copy">
					<p className="rotl-chapter-kicker">Every day until Christmas</p>
					<h2 className="rotl-band-title" id="rotl-advent-title">
						{calendar.doors.length} doors.{" "}
						<mark className="rotl-tag">One a day.</mark>
					</h2>
					<p className="rotl-advent-lede">
						The advent calendar runs{" "}
						{utcDayRange(calendar.firstDate, calendar.lastDate)}. Play{" "}
						{PLAY_MINUTES} minutes on a Titan server and open the day's door for
						its reward.
					</p>
					{plus > 0 ? (
						<p className="rotl-advent-plus">
							The last door, on {utcDayLabel(calendar.lastDate)}, also gives{" "}
							{plusMonthsText(plus)} of Titan+.
						</p>
					) : null}
					{line ? (
						<p className="rotl-advent-status">
							<span aria-hidden="true" className="rotl-advent-pill-mark" />
							{line}.
							{viewer && opened > 0
								? ` You have opened ${opened} of ${calendar.doors.length}.`
								: ""}
						</p>
					) : null}
					<div className="rotl-actions">
						<Link
							className="rotl-button rotl-button--gold"
							href={"/advent" as Route}
						>
							Open the advent calendar
							<ArrowRightIcon aria-hidden="true" className="size-4" />
						</Link>
					</div>
				</div>
				<div className="rotl-advent-board">
					<ol aria-label="The doors" className="rotl-advent-doors">
						{calendar.doors.map((door) => (
							<li
								className={cn(
									"rotl-advent-door",
									`rotl-advent-door--${keyState(door)}`,
									door.state === "ready" && "rotl-advent-door--ready",
									door.day === calendar.today && "rotl-advent-door--now"
								)}
								key={door.day}
							>
								<span aria-hidden="true">{door.day}</span>
								<span className="sr-only">{doorLabel(door, viewer)}</span>
								{plus > 0 && door.date === calendar.lastDate ? (
									<span aria-hidden="true" className="rotl-advent-door-plus">
										Plus
									</span>
								) : null}
							</li>
						))}
					</ol>
					<ul aria-hidden="true" className="rotl-advent-key">
						{KEY.filter((k) =>
							calendar.doors.some((d) => keyState(d) === k.state)
						).map((k) => (
							<li key={k.state}>
								<span
									className={cn(
										"rotl-advent-swatch",
										`rotl-advent-door--${k.state}`
									)}
								/>
								{k.label}
							</li>
						))}
					</ul>
				</div>
			</div>
		</section>
	);
}
