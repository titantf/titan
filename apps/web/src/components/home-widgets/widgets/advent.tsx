"use client";

import type {
	AdventCalendarView,
	AdventDoor,
	AdventViewer,
} from "@hype/contracts/advent";
import { adventMinutes } from "@hype/contracts/advent-rules";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { FlameIcon, GiftIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import {
	currentStreak,
	lastDoorLine,
	lateLine,
	nextDoorDay,
	streakText,
	tileLook,
} from "@/components/xmas/advent/advent-card-model";
import {
	AdventMiniDoors,
	adventDoorHref,
	TILE_TONE,
} from "@/components/xmas/advent/advent-mini-doors";
import {
	ADVENT_QUERY_KEY,
	fetchAdvent,
} from "@/components/xmas/advent/advent-query";
import { placedPresent } from "@/components/xmas/advent/cabin-layout";
import { PLAY_MINUTES, rewardListText } from "@/components/xmas/advent/copy";
import { Gift3D } from "@/components/xmas/gift-3d/gift-3d";
import { adventReward } from "@/components/xmas/gift-3d/reward-kind";
import type { GiftPhase } from "@/components/xmas/gift-3d/timeline";
import { adventWrap } from "@/components/xmas/gift-3d/wraps";
import { Countdown } from "@/components/xmas/shared/countdown";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import {
	WidgetButton,
	WidgetCard,
	WidgetLink,
	WidgetStatus,
} from "../widget-card";
import { useWidgetSeed } from "../widget-seed";

/** The words under "Door 20" in today's row, and its state pill. */
function todayParts(t: Translate, door: AdventDoor, viewer: AdventViewer) {
	if (door.state === "opened") {
		return {
			line: door.reward?.length
				? rewardListText(door.reward)
				: t("Opened today."),
			status: <WidgetStatus tone="soon">{t("Opened")}</WidgetStatus>,
		};
	}
	if (door.state === "ready") {
		return {
			line: t("Your {count} minutes are in. Open it on the calendar.", {
				count: PLAY_MINUTES,
			}),
			status: <WidgetStatus tone="ready">{t("Ready")}</WidgetStatus>,
		};
	}
	const played = Math.min(
		PLAY_MINUTES,
		adventMinutes(viewer.playedTodaySeconds)
	);
	return {
		line: t("{played} of {count} minutes played today", {
			count: PLAY_MINUTES,
			played,
		}),
		status: <WidgetStatus tone="soon">{t("Today")}</WidgetStatus>,
	};
}

/** How today's present moves: shut, shaking when it can be opened, or open. */
const PRESENT_PHASE = {
	opened: "open",
	ready: "waiting",
} as const satisfies Partial<Record<AdventDoor["state"], GiftPhase>>;

/**
 * Today's present in 3D (#1261), in the room's paper for that day: it gives
 * a small shake when it is ready to open, and stands open with the first
 * reward over it once opened. The door's numbered tile stands in while it
 * loads and without WebGL.
 */
function TodayPresent({ door }: { door: AdventDoor }) {
	const first = door.reward?.[0];
	const reward = useMemo(() => (first ? adventReward(first) : null), [first]);
	const phase: GiftPhase =
		door.state === "opened" || door.state === "ready"
			? PRESENT_PHASE[door.state]
			: "idle";
	const tile = (
		<span
			aria-hidden="true"
			className={cn(
				"grid size-10 place-items-center rounded-lg font-display font-extrabold text-lg tabular-nums",
				TILE_TONE[tileLook(door, true)]
			)}
		>
			{door.day}
		</span>
	);
	return (
		<Gift3D
			className="grid size-16 shrink-0 place-items-center"
			fallback={tile}
			framing={phase === "open" ? "stage" : "box"}
			phase={phase}
			reward={reward}
			wrap={adventWrap(placedPresent(door.day)?.wrap ?? door.day)}
		/>
	);
}

/** Today's door: its present, state, reward or play time, and Open when ready. */
function TodayRow({
	door,
	viewer,
}: {
	door: AdventDoor;
	viewer: AdventViewer;
}) {
	const t = useT();
	const { line, status } = todayParts(t, door, viewer);
	const played = Math.min(
		PLAY_MINUTES,
		adventMinutes(viewer.playedTodaySeconds)
	);
	return (
		<div className="flex items-center gap-3">
			<TodayPresent door={door} />
			<div className="min-w-0 flex-1">
				<p className="flex items-center gap-1.5 font-semibold text-sm">
					{t("Door {day}", { day: door.day })} {status}
				</p>
				<p className="truncate text-muted-foreground text-xs">
					<CurrencyText>{line}</CurrencyText>
				</p>
				{door.state === "today" ? (
					<div
						aria-label={t("Play time today")}
						aria-valuemax={PLAY_MINUTES}
						aria-valuemin={0}
						aria-valuenow={played}
						className="mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]"
						role="progressbar"
					>
						<div
							className="h-full rounded-full bg-[#f0a53a]"
							style={{ width: `${(played / PLAY_MINUTES) * 100}%` }}
						/>
					</div>
				) : null}
			</div>
			{door.state === "ready" ? (
				<WidgetButton
					href={adventDoorHref(door.day)}
					label={t("Open door {day}", { day: door.day })}
				>
					{t("Open")}
				</WidgetButton>
			) : null}
		</div>
	);
}

function Stat({
	children,
	icon,
	label,
}: {
	children: ReactNode;
	icon: ReactNode;
	label: string;
}) {
	return (
		<div className="rounded-xl bg-foreground/[0.04] p-2.5">
			<dt className="flex items-center gap-1 font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
				{icon}
				{label}
			</dt>
			{children}
		</div>
	);
}

/** The next reward: today's door while it is shut, else the next door's clock. */
function NextReward({
	calendar,
	onDue,
	todayDoor,
	viewer,
}: {
	calendar: AdventCalendarView;
	onDue: () => void;
	todayDoor: AdventDoor | undefined;
	viewer: AdventViewer;
}) {
	const t = useT();
	if (todayDoor && todayDoor.state !== "opened") {
		const left =
			PLAY_MINUTES -
			Math.min(PLAY_MINUTES, adventMinutes(viewer.playedTodaySeconds));
		const toGo =
			left === 1
				? t("{count} minute of play to go", { count: left })
				: t("{count} minutes of play to go", { count: left });
		const status = todayDoor.state === "ready" ? t("Ready now") : toGo;
		return (
			<>
				<dd className="font-semibold text-sm">
					{t("Door {day}", { day: todayDoor.day })}
				</dd>
				<dd className="text-muted-foreground text-xs">{status}</dd>
			</>
		);
	}
	const next = nextDoorDay(calendar);
	if (next === null || !calendar.nextDoorAt) {
		return (
			<>
				<dd className="font-semibold text-sm">{t("All doors are out")}</dd>
				<dd className="text-muted-foreground text-xs">
					{t("That was the last one.")}
				</dd>
			</>
		);
	}
	return (
		<>
			<dd className="font-semibold text-sm">
				{t("Door {day}", { day: next })}
			</dd>
			<dd className="text-muted-foreground text-xs tabular-nums">
				opens in <Countdown onDone={onDue} to={calendar.nextDoorAt} />
			</dd>
		</>
	);
}

/** Streak, next reward, a door to dig out or open late, the last door's Titan+. */
function ViewerPart({
	calendar,
	onDue,
	viewer,
}: {
	calendar: AdventCalendarView;
	onDue: () => void;
	viewer: AdventViewer;
}) {
	const t = useT();
	const todayDoor = calendar.doors.find((d) => d.day === calendar.today);
	const streak = currentStreak(calendar.doors, calendar.today);
	const todayOpen = todayDoor?.state === "opened";
	let keep = t("Open today's door to start one.");
	if (todayOpen) {
		keep = t("Today's door included.");
	} else if (streak > 0) {
		keep = t("Open today's door to keep it.");
	}
	const dig = calendar.doors.find((d) => d.snowReady);
	const late = calendar.doors.find((d) => d.state === "late");
	const lateText = lateLine(calendar, viewer);
	const lastDoor = lastDoorLine(calendar);
	return (
		<>
			{todayDoor ? <TodayRow door={todayDoor} viewer={viewer} /> : null}
			<dl className="grid grid-cols-2 gap-2">
				<Stat
					icon={<FlameIcon aria-hidden="true" className="size-3" />}
					label={t("Streak")}
				>
					<dd className="font-semibold text-sm">{streakText(streak)}</dd>
					<dd className="text-muted-foreground text-xs">{keep}</dd>
				</Stat>
				<Stat
					icon={<GiftIcon aria-hidden="true" className="size-3" />}
					label={t("Next reward")}
				>
					<NextReward
						calendar={calendar}
						onDue={onDue}
						todayDoor={todayDoor}
						viewer={viewer}
					/>
				</Stat>
			</dl>
			{dig ? (
				<p className="text-xs">
					<Link
						className="font-semibold text-brand-text hover:underline"
						href={adventDoorHref(dig.day)}
					>
						{t("Door {day} is ready to dig out of the snow.", { day: dig.day })}
					</Link>
				</p>
			) : null}
			{late && lateText ? (
				<p className="text-xs">
					<Link
						className="font-semibold text-brand-text hover:underline"
						href={adventDoorHref(late.day)}
					>
						{lateText}
					</Link>
				</p>
			) : null}
			{lastDoor ? (
				<p className="text-muted-foreground text-xs">{lastDoor}</p>
			) : null}
		</>
	);
}

/**
 * The Advent card (#996): today's door (open or opened), the current streak,
 * the next reward and the 25 doors, each a link to the calendar page.
 * Signed out it shows only the doors. Starts from the page's own read
 * (widget seed) and shares the calendar page's query, so a door opened there
 * shows here. Draws nothing unless the calendar is open (1 to 25 December),
 * and nothing for a banned account.
 */
export function AdventWidget() {
	const t = useT();
	const { advent } = useWidgetSeed();
	const query = useQuery({
		initialData: advent ?? undefined,
		queryFn: fetchAdvent,
		queryKey: ADVENT_QUERY_KEY,
		retry: false,
		staleTime: 30_000,
	});
	const calendar = query.data?.calendar ?? null;
	const viewer = query.data?.viewer ?? null;
	if (calendar?.phase !== "open" || viewer?.banned) {
		return null;
	}
	const onDue = () => {
		window.setTimeout(() => query.refetch(), 1500);
	};
	return (
		<WidgetCard
			action={<WidgetLink href="/advent">{t("Open calendar")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.advent)}
		>
			<div className="space-y-3">
				{viewer ? (
					<ViewerPart calendar={calendar} onDue={onDue} viewer={viewer} />
				) : null}
				<AdventMiniDoors calendar={calendar} viewer={viewer} />
			</div>
		</WidgetCard>
	);
}
