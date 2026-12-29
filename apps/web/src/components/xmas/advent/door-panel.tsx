"use client";

import type {
	AdventCalendarView,
	AdventDoor,
	AdventViewer,
} from "@hype/contracts/advent";
import {
	ADVENT_CONSOLATION_CENTS,
	ADVENT_REFRESH_SECONDS,
	ADVENT_TOTAL_PLAY_SECONDS,
	adventMinutes,
} from "@hype/contracts/advent-rules";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { OpenSection } from "@/components/core/open-section";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { CountStepper } from "@/components/steps/stepper";

import { utcDayLabel } from "../shared/season";
import { lateReady, PLAY_MINUTES } from "./copy";
import { RewardList } from "./rewards";

const TOTAL_HOURS = ADVENT_TOTAL_PLAY_SECONDS / 3600;

const STATE_WORD: Record<AdventDoor["state"], string> = {
	future: "Not open yet",
	late: "Open late",
	missed: "Missed",
	opened: "Opened",
	ready: "Ready",
	snowed: "Snowed in",
	today: "Today",
};

const STATE_TONE: Record<AdventDoor["state"], string> = {
	future: "bg-tint-strong text-muted-foreground",
	late: "bg-tint-strong text-foreground",
	missed: "bg-tint-strong text-muted-foreground",
	opened: "bg-success/15 text-success",
	ready: "bg-brand text-brand-foreground",
	snowed: "bg-tint-strong text-foreground",
	today: "bg-warning/15 text-warning",
};

/** "18 of 30 minutes played today" (or "for a missed door") with a bar. */
function PlayProgress({ late, seconds }: { late: boolean; seconds: number }) {
	const what = late ? "played today for a missed door" : "played today";
	const minutes = Math.min(PLAY_MINUTES, adventMinutes(seconds));
	return (
		<div>
			<p className="font-semibold text-[15px]">
				<span className="tabular-nums">{minutes}</span> of {PLAY_MINUTES}{" "}
				minutes {what}
			</p>
			<CountStepper
				className="mt-2"
				label={`Minutes ${what}`}
				max={PLAY_MINUTES}
				value={minutes}
			/>
			<p className="mt-2 text-muted-foreground text-sm">
				Play on any Titan server. This updates about every{" "}
				{ADVENT_REFRESH_SECONDS === 60
					? "minute"
					: `${ADVENT_REFRESH_SECONDS} seconds`}
				; time spent away from the keyboard counts too.
			</p>
		</div>
	);
}

/** Says why a door will pay less, for accounts under 5 hours of play. */
function FiveHourNote({ viewer }: { viewer: AdventViewer }) {
	if (viewer.fullRewards) {
		return null;
	}
	const hours = Math.floor((viewer.totalPlaySeconds / 3600) * 10) / 10;
	return (
		<p className="rounded-xl bg-warning/10 px-3 py-2 text-sm">
			Your account has {hours} of the {TOTAL_HOURS} hours of play that unlock
			full rewards. Until then a door pays its credits, plus{" "}
			<CurrencyAmount amount={ADVENT_CONSOLATION_CENTS} currency="credits" /> in
			place of anything else.
		</p>
	);
}

function OpenedBody({ door }: { door: AdventDoor }) {
	return (
		<>
			{door.flavour ? (
				<p className="text-[15px] text-muted-foreground">{door.flavour}</p>
			) : null}
			<RewardList parts={door.reward ?? []} />
			{door.reduced ? (
				<p className="rounded-xl bg-warning/10 px-3 py-2 text-sm">
					Your account was under {TOTAL_HOURS} hours of play, so this door paid
					credits in place of its other rewards.
				</p>
			) : null}
			{door.openedAt ? (
				<p className="text-muted-foreground text-sm">
					<RelativeTime date={door.openedAt} prefix="Opened" withTitle />
				</p>
			) : null}
		</>
	);
}

/** Today's door, or a missed one that can be opened late: play time and Open. */
function PlayBody({
	calendar,
	door,
	viewer,
	opening,
	onOpen,
}: {
	calendar: AdventCalendarView;
	door: AdventDoor;
	viewer: AdventViewer | null;
	opening: boolean;
	onOpen: (day: number) => void;
}) {
	const late = door.state === "late";
	const lateNote = late ? (
		<p className="text-[15px]">
			This door's day has passed, but you can still open it late until 24:00 UTC
			on {utcDayLabel(calendar.lastDate)}. You get the same reward; it does not
			count for your streak. After the first {PLAY_MINUTES} minutes of a day,
			every {PLAY_MINUTES} minutes more opens one missed door.
		</p>
	) : null;
	if (!viewer) {
		return (
			<>
				{lateNote ?? (
					<p className="text-[15px]">
						Sign in to open today's door. It needs {PLAY_MINUTES} minutes of
						play on a Titan server today.
					</p>
				)}
				<SteamSignInButton callbackURL="/advent" size="default" />
			</>
		);
	}
	if (viewer.banned) {
		return (
			<p className="text-[15px]">
				This account is banned. Banned accounts cannot open doors.
			</p>
		);
	}
	const ready = late ? lateReady(viewer) : door.state === "ready";
	return (
		<>
			{lateNote}
			<PlayProgress
				late={late}
				seconds={late ? viewer.latePlaySeconds : viewer.playedTodaySeconds}
			/>
			<FiveHourNote viewer={viewer} />
			<div className="flex flex-wrap items-center gap-2">
				<Button
					disabled={!ready || opening}
					onClick={() => onOpen(door.day)}
					size="lg"
				>
					{opening ? "Opening" : `Open door ${door.day}${late ? " late" : ""}`}
				</Button>
				{ready ? null : (
					<OpenSection href="/servers">
						<Button
							nativeButton={false}
							render={<Link href="/servers" />}
							size="lg"
							variant="outline"
						>
							Find a server
						</Button>
					</OpenSection>
				)}
			</div>
		</>
	);
}

function SnowedBody({
	calendar,
	door,
	viewer,
	opening,
	onOpen,
}: {
	calendar: AdventCalendarView;
	door: AdventDoor;
	viewer: AdventViewer | null;
	opening: boolean;
	onOpen: (day: number) => void;
}) {
	const until = calendar.snow ? utcDayLabel(calendar.snow.lastDate) : "";
	const next = calendar.doors.find((d) => d.state === "snowed");
	let hint: ReactNode = null;
	if (!viewer) {
		hint = <SteamSignInButton callbackURL="/advent" size="default" />;
	} else if (viewer.banned) {
		hint = <p className="text-sm">Banned accounts cannot open doors.</p>;
	} else if (door.snowReady) {
		hint = (
			<>
				<FiveHourNote viewer={viewer} />
				<Button disabled={opening} onClick={() => onOpen(door.day)} size="lg">
					{opening ? "Digging" : `Dig out door ${door.day}`}
				</Button>
			</>
		);
	} else if (viewer.snowAllowance > 0 && next && next.day !== door.day) {
		hint = (
			<p className="text-sm">
				Door {next.day} is dug out first: the oldest door comes first.
			</p>
		);
	} else {
		hint = (
			<p className="text-sm">
				Play {PLAY_MINUTES} minutes on another day to dig out one more door.
			</p>
		);
	}
	return (
		<>
			<p className="text-[15px]">
				The calendar started after this door's day, so it is snowed in. Until{" "}
				{until} (UTC), each day you play {PLAY_MINUTES} minutes digs out one
				snowed-in door, the oldest first.
			</p>
			{hint}
		</>
	);
}

/** A door that is shut for good. Signed out, it may well be an opened one. */
function ShutBody({ signedIn }: { signedIn: boolean }) {
	if (signedIn) {
		return <p className="text-[15px]">This door stayed shut.</p>;
	}
	return (
		<>
			<p className="text-[15px]">
				The calendar is over. Sign in to see if you opened this door and what it
				gave you.
			</p>
			<SteamSignInButton callbackURL="/advent" size="default" />
		</>
	);
}

/**
 * Everything about one door: what state it is in, what to do about it, and
 * (once opened) what it gave. Today's door shows the play time and the Open
 * button here; the same button works from the scene.
 */
export function DoorPanel({
	calendar,
	viewer,
	door,
	opening,
	onOpen,
}: {
	calendar: AdventCalendarView;
	viewer: AdventViewer | null;
	door: AdventDoor;
	opening: boolean;
	onOpen: (day: number) => void;
}) {
	let body: ReactNode;
	if (door.state === "opened") {
		body = <OpenedBody door={door} />;
	} else if (
		door.state === "today" ||
		door.state === "ready" ||
		door.state === "late"
	) {
		body = (
			<PlayBody
				calendar={calendar}
				door={door}
				onOpen={onOpen}
				opening={opening}
				viewer={viewer}
			/>
		);
	} else if (door.state === "snowed") {
		body = (
			<SnowedBody
				calendar={calendar}
				door={door}
				onOpen={onOpen}
				opening={opening}
				viewer={viewer}
			/>
		);
	} else if (door.state === "missed") {
		body = <ShutBody signedIn={viewer !== null} />;
	} else {
		body = (
			<p className="text-[15px]">
				Opens on {utcDayLabel(door.date)} at 00:00 UTC. What is inside stays a
				secret until then.
			</p>
		);
	}
	return (
		<section
			aria-labelledby="advent-door-title"
			className="space-y-4 rounded-3xl bg-card p-5"
			id="advent-door"
		>
			<header className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h2
					className="font-display font-extrabold text-3xl uppercase tabular-nums leading-none"
					id="advent-door-title"
				>
					Door {door.day}
				</h2>
				<span
					className={`rounded-full px-2.5 py-0.5 font-semibold text-xs ${STATE_TONE[door.state]}`}
				>
					{door.state === "missed" && !viewer
						? "Closed"
						: STATE_WORD[door.state]}
				</span>
				<span className="text-muted-foreground text-sm">
					{utcDayLabel(door.date)}
				</span>
			</header>
			{body}
		</section>
	);
}
