import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import Link from "next/link";
import type { ReactNode } from "react";
import { OpenSection } from "@/components/core/open-section";
import type { ListTab } from "./hub-tabs";
import { KIND } from "./kind-meta";
import type { HubView } from "./types";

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

const same = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((value) => b.includes(value));

/** What would fill the list, when only the status (and one type) is picked. */
function hint(view: HubView): string {
	if (same(view.status, ["ready"])) {
		return "A contract shows up here when every task is done. Daily contracts pay out on their own.";
	}
	if (
		same(view.status, ["claimed", "ended"]) ||
		same(view.status, ["claimed"])
	) {
		return "Claimed, dropped and timed-out contracts are listed here.";
	}
	if (same(view.track, ["tracked"])) {
		return "Track a contract from its card and it shows up here and on your in-game side panel.";
	}
	return "Try fewer filters, or another status.";
}

/** A view that matches nothing: say so, what would fill it, and a way back. */
export function FilterEmpty({
	view,
	onReset,
}: {
	view: HubView;
	onReset: () => void;
}) {
	const kind = view.kind.length === 1 && view.kind[0] ? view.kind[0] : null;
	let title = "Nothing matches these filters";
	if (view.q.trim() !== "") {
		title = `Nothing matches "${view.q.trim()}"`;
	} else if (kind) {
		title = `No ${KIND[kind].plural.toLowerCase()} match these filters`;
	}
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{hint(view)}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<button
					className={buttonVariants({ size: "sm", variant: "outline" })}
					onClick={(event) => {
						keepFocusNear(event);
						onReset();
					}}
					type="button"
				>
					Clear filters
				</button>
			</EmptyContent>
		</Empty>
	);
}

/** What a player who holds nothing on a tab yet is told comes next. */
function emptyWords(tab: ListTab) {
	if (tab === "campaign") {
		return "No campaign is running for you right now. New ones open with events and updates, and count on their own while you play.";
	}
	return "Your first daily contract drops once you play on a Titan server. Everything you get is tracked here on its own.";
}

/** A player who holds nothing on the tab yet: what comes, and where to play. */
export function HubEmpty({ tab = "daily" }: { tab?: ListTab }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>Nothing to track yet</EmptyTitle>
				<EmptyDescription>{emptyWords(tab)}</EmptyDescription>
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
		<div
			aria-busy="true"
			className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6"
		>
			<span className="sr-only">Loading your contracts</span>
			<Skeleton className="h-48 w-full rounded-2xl lg:col-start-2 lg:row-start-1" />
			<div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
				<Skeleton className="h-8 w-72 max-w-full rounded-lg" />
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					{CARD_KEYS.map((key) => (
						<Skeleton className="h-72 w-full rounded-2xl" key={key} />
					))}
				</div>
			</div>
		</div>
	);
}
