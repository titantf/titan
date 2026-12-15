"use client";

import type { AdventCalendarView } from "@hype/contracts/advent";
import {
	ADVENT_CONSOLATION_CENTS,
	ADVENT_TOTAL_PLAY_SECONDS,
} from "@hype/contracts/advent-rules";

import type { Route } from "next";
import Link from "next/link";
import { docsUrl } from "@/components/core/docs-link";
import { Credits } from "@/components/core/num";

import { Countdown } from "../shared/countdown";
import { utcDayLabel, utcDayRange } from "../shared/season";
import { PLAY_MINUTES } from "./copy";

const DAY_MS = 86_400_000;

/** "1 month", "3 months". */
const plusSpan = (months: number): string =>
	months === 1 ? "1 month" : `${months} months`;

/** The UTC day before a moment, as "15 January". */
export const lastShownDay = (closesAt: string): string =>
	utcDayLabel(
		new Date(Date.parse(closesAt) - DAY_MS).toISOString().slice(0, 10)
	);

/** The countdown to the next door (00:00 UTC), or to the opening. */
export function NextDoor({
	calendar,
	onDue,
}: {
	calendar: AdventCalendarView;
	/** Called when the countdown reaches zero (time to ask the server again). */
	onDue: () => void;
}) {
	const upcoming = calendar.phase === "upcoming";
	// Before it is live, the first door opens when it goes live, or on door
	// 1's day when that is later.
	const target = upcoming
		? new Date(
				Math.max(
					Date.parse(calendar.liveAt),
					Date.parse(`${calendar.firstDate}T00:00:00.000Z`)
				)
			).toISOString()
		: calendar.nextDoorAt;
	if (calendar.phase === "keepsake" || !target) {
		return (
			<section className="rounded-3xl bg-card p-5">
				<h2 className="font-semibold text-muted-foreground text-sm">
					{calendar.phase === "keepsake" ? "The calendar is over" : "Last door"}
				</h2>
				<p className="mt-1 text-[15px]">
					{calendar.phase === "keepsake"
						? `Your doors stay on this wall until ${lastShownDay(calendar.closesAt)}. Nothing can be opened now.`
						: "Today's is the last door of the calendar."}
				</p>
			</section>
		);
	}
	return (
		<section className="rounded-3xl bg-card p-5">
			<h2 className="font-semibold text-muted-foreground text-sm">
				{upcoming ? "The first door opens in" : "Next door in"}
			</h2>
			<p className="mt-1 font-display font-extrabold text-4xl uppercase leading-none">
				<Countdown onDone={onDue} to={target} />
			</p>
			<p className="mt-2 text-muted-foreground text-sm">
				A new door opens every day at 00:00 UTC.
			</p>
		</section>
	);
}

/** The rules in three short lines, and the one line about snowed-in doors. */
export function RulesPanel({ calendar }: { calendar: AdventCalendarView }) {
	const range = utcDayRange(calendar.firstDate, calendar.lastDate);
	return (
		<section className="rounded-3xl bg-card p-5">
			<h2 className="font-display font-extrabold text-xl uppercase leading-none">
				How it works
			</h2>
			<ol className="mt-3 space-y-2 text-[15px]">
				<li>
					One door a day, {range}. A day runs from 00:00 to 24:00 UTC, and its
					door opens once you have played {PLAY_MINUTES} minutes on a Titan
					server that day.
				</li>
				<li>
					A missed door stays shut. Doors cannot be bought, skipped or gifted.
				</li>
				<li>
					Under {ADVENT_TOTAL_PLAY_SECONDS / 3600} hours of total play, a door
					pays its credits plus{" "}
					<Credits cents={ADVENT_CONSOLATION_CENTS} unit /> in place of anything
					else.
				</li>
			</ol>
			{calendar.lastDoorPlusMonths > 0 ? (
				<p className="mt-3 rounded-xl bg-tint px-3 py-2 text-sm">
					The last door, on {utcDayLabel(calendar.lastDate)}, also gives{" "}
					{plusSpan(calendar.lastDoorPlusMonths)} of Titan+, added on top of any
					time you have left.
				</p>
			) : null}
			{calendar.snow ? (
				<p className="mt-3 rounded-xl bg-tint px-3 py-2 text-sm">
					We started late, so the {calendar.snow.doors} doors before{" "}
					{utcDayLabel(calendar.liveAt.slice(0, 10))} are snowed in: until{" "}
					{utcDayLabel(calendar.snow.lastDate)}, each day you play{" "}
					{PLAY_MINUTES} minutes digs one out, oldest first.
				</p>
			) : null}
			<p className="mt-3 text-sm">
				<Link
					className="font-semibold text-brand-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={docsUrl("community/advent-calendar") as Route}
				>
					Advent calendar rules in the docs
				</Link>
			</p>
		</section>
	);
}
