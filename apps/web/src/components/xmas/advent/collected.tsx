"use client";

import type {
	AdventCalendarView,
	AdventDoor,
	AdventViewer,
} from "@hype/contracts/advent";
import { ADVENT_DOORS, adventMinutes } from "@hype/contracts/advent-rules";
import { Button } from "@hype/ui/components/button";

import { PLAY_MINUTES } from "./copy";
import { CollectedStrip, RewardList } from "./rewards";

/** The few words next to "Today: door 12" in the phone bar. */
function todaySummary(door: AdventDoor, playedSeconds: number | null): string {
	if (door.state === "opened") {
		return "opened";
	}
	if (door.state === "ready") {
		return "ready to open";
	}
	if (playedSeconds === null) {
		return "sign in to open";
	}
	return `${adventMinutes(playedSeconds)} of ${PLAY_MINUTES} minutes played`;
}

function StreakLine({
	viewer,
	hasKeepsake,
}: {
	viewer: AdventViewer;
	hasKeepsake: boolean;
}) {
	const { from, intact } = viewer.streak;
	if (from === null) {
		return null;
	}
	return (
		<p className="mt-2 text-muted-foreground text-sm">
			{intact
				? `You have opened every door since door ${from}.`
				: `Your run from door ${from} ended with a missed door.`}
			{intact && hasKeepsake && !viewer.keepsake
				? " Keep it up through the last door for a keepsake."
				: ""}
		</p>
	);
}

/** "Today: door 12" pinned to the top of a phone screen. */
export function TodayBar({
	door,
	viewer,
	pending,
	onOpen,
	onShow,
}: {
	door: AdventDoor;
	viewer: AdventViewer | null;
	pending: boolean;
	onOpen: () => void;
	onShow: () => void;
}) {
	const canOpen = door.state === "ready" && viewer !== null && !viewer.banned;
	return (
		<div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 mb-3 flex items-center justify-between gap-3 bg-background px-4 py-2 md:hidden">
			<p className="min-w-0 truncate text-sm">
				<span className="font-bold">Today: door {door.day}</span>{" "}
				<span className="text-muted-foreground">
					{todaySummary(door, viewer?.playedTodaySeconds ?? null)}
				</span>
			</p>
			{canOpen ? (
				<Button disabled={pending} onClick={onOpen} size="sm">
					Open
				</Button>
			) : (
				<Button onClick={onShow} size="sm" variant="outline">
					Show
				</Button>
			)}
		</div>
	);
}

export function Collected({
	calendar,
	viewer,
	landed,
	selected,
	onPick,
}: {
	calendar: AdventCalendarView;
	viewer: AdventViewer | null;
	landed: number | null;
	selected: number;
	onPick: (day: number) => void;
}) {
	const opened = calendar.doors.filter((d) => d.state === "opened").length;
	return (
		<section aria-labelledby="advent-collected" className="mt-6">
			<div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="advent-collected"
				>
					What you have collected
				</h2>
				{viewer ? (
					<p className="text-muted-foreground text-sm tabular-nums">
						{opened} of {ADVENT_DOORS} doors opened
					</p>
				) : null}
			</div>
			<CollectedStrip
				doors={calendar.doors}
				landed={landed}
				onPick={onPick}
				selected={selected}
			/>
			{viewer ? (
				<StreakLine hasKeepsake={calendar.streakKeepsake} viewer={viewer} />
			) : null}
			{viewer?.keepsake ? (
				<div className="mt-3 rounded-2xl bg-tint p-4">
					<p className="mb-2 font-semibold text-sm">Your keepsake</p>
					<RewardList parts={viewer.keepsake} />
				</div>
			) : null}
		</section>
	);
}
