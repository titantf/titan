"use client";

import type { HuntAnswer, HuntClueKind, HuntView } from "@hype/contracts/hunt";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	Gamepad2Icon,
	LockIcon,
	type LucideIcon,
	MapIcon,
	MapPinIcon,
} from "lucide-react";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { useNow } from "@/hooks/use-now";

import { NextPrize } from "./hunt-prize";
import { type ClueStep, clueSteps, countdown, nowTitle } from "./hunt-words";

const CLUES: Record<HuntClueKind, { Icon: LucideIcon; label: string }> = {
	area: { Icon: MapPinIcon, label: "Area" },
	map: { Icon: MapIcon, label: "Map" },
	mode: { Icon: Gamepad2Icon, label: "Game mode" },
};

const TITLE =
	"text-balance font-display font-extrabold text-2xl uppercase leading-none sm:text-3xl";
const MAIN_BUTTON = cn(
	buttonVariants({ size: "lg", variant: "secondary" }),
	"h-11 w-full bg-white px-5 hover:bg-white/90 sm:w-auto"
);

/** A big clock to `at`; `soon` once that time has come. */
function Clock({
	at,
	label,
	soon,
}: {
	at: string | null;
	label: string;
	soon: string;
}) {
	const left = countdown(at, useNow());
	return left ? (
		<p>
			<span className="block text-sm text-white/85">{label}</span>
			<span
				className="font-display font-extrabold text-5xl tabular-nums leading-tight"
				role="timer"
				suppressHydrationWarning
			>
				{left}
			</span>
		</p>
	) : (
		<p className="text-white/90" suppressHydrationWarning>
			{soon}
		</p>
	);
}

/** The time until the next clue, where that clue will be. */
function NextClue({ at }: { at: string | null }) {
	const left = countdown(at, useNow());
	return (
		<span className="tabular-nums" suppressHydrationWarning>
			{left ? `Next clue in ${left}` : "Coming in a moment"}
		</span>
	);
}

function Clue({
	nextClueAt,
	step: { kind, state, text },
}: {
	nextClueAt: string | null;
	step: ClueStep;
}) {
	const { Icon, label } = CLUES[kind];
	const known = state === "known";
	const words = state === "later" ? "After that" : text;
	const Shown = known ? Icon : LockIcon;
	return (
		<li
			className={cn(
				"flex items-start gap-3 rounded-xl px-3 py-2.5",
				known ? "bg-white/15" : "bg-black/20 text-white/85"
			)}
		>
			<Shown aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
			<span className="min-w-0">
				<span className="block text-sm text-white/85">{label}</span>
				<span className="block break-words font-semibold">
					{state === "next" ? <NextClue at={nextClueAt} /> : null}
					{words}
				</span>
			</span>
		</li>
	);
}

/** The steps to the card that is out: what is known, and what is still to come. */
function Clues({ now }: { now: HuntView["now"] }) {
	return (
		<ol aria-label="Clues" className="grid gap-2 sm:grid-cols-3">
			{clueSteps(now).map((step) => (
				<Clue key={step.kind} nextClueAt={now.nextClueAt} step={step} />
			))}
		</ol>
	);
}

/** The end of the running hunt, under its name. */
export function HuntEnds({ at }: { at: string }) {
	const left = countdown(at, useNow());
	return (
		<p className="text-muted-foreground text-sm" suppressHydrationWarning>
			Ends <ViewerDate at={at} format="time" />
			{left ? `, in ${left}` : null}
		</p>
	);
}

/** Between two hunts: when the next one starts, and what for. */
export function NextHunt({
	next: { at, prize },
}: {
	next: NonNullable<HuntAnswer["next"]>;
}) {
	return (
		<section
			aria-labelledby="hunt-next"
			className="hunt-panel space-y-5 p-5 sm:p-6"
		>
			<h2 className={TITLE} id="hunt-next">
				The next hunt
			</h2>
			<Clock at={at} label="It starts in" soon="It starts in a moment." />
			{prize ? <NextPrize prize={prize} /> : null}
		</section>
	);
}

/** What the player does now, with the one button for it. */
function Todo({ phase }: { phase: HuntView["now"]["phase"] }) {
	return phase === "race" ? (
		<>
			<p className="max-w-prose text-pretty text-white/90">
				Now it is about who holds them. Trade, buy or ask for the cards you
				miss. The first player with all nine wins.
			</p>
			<a className={cn(MAIN_BUTTON, "text-[#611619]")} href="#hunt-cards">
				See who holds which card
			</a>
		</>
	) : (
		<>
			<p className="max-w-prose text-pretty text-white/90">
				{phase === "hidden"
					? "Join a server that fits the clues and walk into the card before somebody else does."
					: "It can be on any of our servers. Three clues follow here: the game mode, the map, then the area."}
			</p>
			<Link className={cn(MAIN_BUTTON, "text-[#1d3b51]")} href="/servers">
				Find a server
			</Link>
		</>
	);
}

/** What goes on now: the time to the next card, or the clues to the one that is out. */
export function HuntNowPanel({ hunt }: { hunt: HuntView }) {
	const { nextAt, phase } = hunt.now;
	return (
		<section
			aria-labelledby="hunt-now"
			className="hunt-panel h-full space-y-5 p-5 sm:p-6"
			data-tone={phase === "race" ? "red" : undefined}
		>
			<h2 className={TITLE} id="hunt-now">
				<span role="status">{nowTitle(hunt)}</span>
			</h2>
			{phase === "waiting" ? (
				<Clock
					at={nextAt}
					label="It is hidden in"
					soon="It shows up on one of our servers soon."
				/>
			) : null}
			{phase === "hidden" ? <Clues now={hunt.now} /> : null}
			<Todo phase={phase} />
		</section>
	);
}
