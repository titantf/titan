import { formatSpan } from "@hype/contracts/contract-time";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import Link from "next/link";
import type { ReactNode } from "react";
import { OpenSection } from "@/components/core/open-section";
import { LocalTime } from "./hub-clock";
import { KIND } from "./kind-meta";
import type { ContractsHub, HubFilter } from "./types";

/** A zone title in the display face with a short note beside it. */
export function ZoneHeading({
	id,
	title,
	note,
}: {
	id: string;
	title: string;
	note?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pb-3">
			<h2
				className="font-display font-extrabold text-xl uppercase leading-none"
				id={id}
			>
				{title}
			</h2>
			{note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
		</div>
	);
}

/** The free quest slots as one dashed box, with the time of the next drop. */
export function QuestSlots({
	free,
	nextDropMs,
	nowMs,
}: {
	free: number;
	nextDropMs: number | null;
	nowMs: number;
}) {
	if (free <= 0) {
		return null;
	}
	return (
		<div className="rounded-2xl border border-border border-dashed px-4 py-5 text-center">
			<p className="font-display font-extrabold text-lg uppercase leading-none">
				{free === 1 ? "1 empty slot" : `${free} empty slots`}
			</p>
			<p className="mt-1.5 text-muted-foreground text-xs">
				{nextDropMs !== null && nextDropMs > nowMs
					? `The next quest drops in ${formatSpan(nextDropMs - nowMs)}, while you are on a Titan server.`
					: "A quest drops the next time you are on a Titan server."}
			</p>
		</div>
	);
}

/**
 * The last tile of the board: when the job board restocks, and that a
 * restock is a roll per job, not a promise. It fills the odd cell of the
 * grid, or runs across both columns under an even number of cards.
 */
export function RestockTile({
	restockMs,
	nowMs,
}: {
	restockMs: number;
	nowMs: number;
}) {
	return (
		<li className="flex flex-col justify-center rounded-2xl border border-border border-dashed px-4 py-5 text-center md:odd:col-span-2">
			<p className="font-display font-extrabold text-lg uppercase leading-none">
				Jobs restock in {formatSpan(restockMs - nowMs)}
			</p>
			<p className="mx-auto mt-1.5 max-w-sm text-muted-foreground text-xs">
				The board restocks on <LocalTime date={restockMs} nowMs={nowMs} />. Each
				job has its own chance to return, so a restock can bring nothing new.
			</p>
		</li>
	);
}

const NOTHING: Record<HubFilter["show"], { text: string; title: string }> = {
	done: {
		text: "Claimed, dropped and timed-out contracts are listed here.",
		title: "Nothing finished yet",
	},
	open: {
		text: "Nothing of this kind is running right now.",
		title: "Nothing active",
	},
	ready: {
		text: "A contract shows up here when every task is done. Quests pay out on their own.",
		title: "Nothing to claim",
	},
};

/** A filter that matches nothing: say which, and what would fill it. */
export function FilterEmpty({
	filter,
	hub,
	onReset,
}: {
	filter: HubFilter;
	hub: ContractsHub;
	onReset: () => void;
}) {
	const words = NOTHING[filter.show];
	const side =
		filter.kind === "side" && filter.show === "open"
			? `Side contracts pop up while you play. Today: ${hub.side.today} of ${hub.side.perDay}.`
			: null;
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>
					{filter.kind === "all"
						? words.title
						: `${words.title}: ${KIND[filter.kind].plural}`}
				</EmptyTitle>
				<EmptyDescription>{side ?? words.text}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<button
					className={buttonVariants({ size: "sm", variant: "outline" })}
					onClick={onReset}
					type="button"
				>
					Show everything active
				</button>
			</EmptyContent>
		</Empty>
	);
}

/** A player who holds nothing yet: when things arrive, and where to play. */
export function HubEmpty({ hub, nowMs }: { hub: ContractsHub; nowMs: number }) {
	const restock = new Date(hub.jobs.nextRestockAt).getTime();
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>Nothing to track yet</EmptyTitle>
				<EmptyDescription>
					The job board restocks in {formatSpan(restock - nowMs)}. Your first
					quest drops once you play on a Titan server, and side contracts pop up
					during a round. Everything you get is tracked here on its own.
				</EmptyDescription>
			</EmptyHeader>
			<OpenSection href="/servers">
				<EmptyContent>
					<Link className={buttonVariants({ size: "sm" })} href="/servers">
						Find a server
					</Link>
				</EmptyContent>
			</OpenSection>
		</Empty>
	);
}

const CARD_KEYS = ["a", "b", "c", "d"];

/** The page while the first answer loads: the same blocks, greyed. */
export function HubSkeleton() {
	return (
		<div aria-busy="true" className="space-y-5">
			<span className="sr-only">Loading your contracts</span>
			<Skeleton className="h-24 w-full rounded-2xl" />
			<Skeleton className="h-8 w-72 max-w-full rounded-full" />
			<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
				{CARD_KEYS.map((key) => (
					<Skeleton className="h-72 w-full rounded-2xl" key={key} />
				))}
			</div>
		</div>
	);
}
