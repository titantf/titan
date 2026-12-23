"use client";

import type { StaffQueueKey, StaffQueues } from "@hype/contracts/staff-queues";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowRightIcon,
	BookOpenIcon,
	CalendarIcon,
	CircleCheckIcon,
	ImageIcon,
	type LucideIcon,
	MapIcon,
	ScaleIcon,
	SwordsIcon,
	TicketIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Num } from "@/components/core/num";
import { SkeletonOf } from "@/components/site/skullet";

import { useStaffQueues } from "./admin-sidebar";

interface Queue {
	/** What one waiting item is, for the count line. */
	empty: string;
	href: Route;
	icon: LucideIcon;
	key: StaffQueueKey;
	title: string;
	waiting: (n: number) => string;
}

const QUEUES: Queue[] = [
	{
		empty: "No open tickets",
		href: "/admin/support/tickets",
		icon: TicketIcon,
		key: "tickets",
		title: "Tickets",
		waiting: (n) => (n === 1 ? "ticket needs a reply" : "tickets need a reply"),
	},
	{
		empty: "No events to review",
		href: "/admin/events",
		icon: CalendarIcon,
		key: "events",
		title: "Events",
		waiting: (n) => (n === 1 ? "event to review" : "events to review"),
	},
	{
		empty: "No screenshots to review",
		href: "/admin/gallery" as Route,
		icon: ImageIcon,
		key: "gallerySubmissions",
		title: "Screenshots",
		waiting: (n) =>
			n === 1 ? "screenshot to review" : "screenshots to review",
	},
	{
		empty: "No open requests",
		href: "/admin/servers/maps",
		icon: MapIcon,
		key: "mapRequests",
		title: "Map requests",
		waiting: (n) => (n === 1 ? "request to answer" : "requests to answer"),
	},
	{
		empty: "No missions to review",
		href: "/admin/mission-submissions" as Route,
		icon: SwordsIcon,
		key: "missionSubmissions",
		title: "Mission reviews",
		waiting: (n) => (n === 1 ? "mission to review" : "missions to review"),
	},
	{
		empty: "No articles to review",
		href: "/admin/support/help",
		icon: BookOpenIcon,
		key: "helpArticles",
		title: "Help articles",
		waiting: (n) => (n === 1 ? "article to review" : "articles to review"),
	},
	{
		empty: "No votes waiting on you",
		href: "/admin/ban-reviews",
		icon: ScaleIcon,
		key: "banReviews",
		title: "Ban reviews",
		waiting: (n) => (n === 1 ? "case needs your vote" : "cases need your vote"),
	},
];

/** Layout only, never shown: two busy queues and three quiet ones. */
const SAMPLE_QUEUES: StaffQueues = {
	banReviews: 0,
	events: 0,
	gallerySubmissions: null,
	helpArticles: 0,
	mapRequests: 4,
	missionSubmissions: 0,
	tickets: 12,
};

/**
 * "Waiting for staff": one tile per review queue, on the console home. A queue
 * with work is filled with the attention tone and shows its number large; an
 * empty one is quiet. Each tile opens its manager.
 */
export function QueueTiles() {
	const { data, isError } = useStaffQueues();
	if (isError) {
		return (
			<p className="rounded-xl bg-card p-4 text-muted-foreground text-sm">
				The queue counts could not be loaded. The managers still work.
			</p>
		);
	}
	return (
		<SkeletonOf data={data} label="Loading the queues" sample={SAMPLE_QUEUES}>
			{(counts) => <Tiles counts={counts} />}
		</SkeletonOf>
	);
}

/** One tile per queue, and a quiet line when nothing waits. */
function Tiles({ counts }: { counts: StaffQueues }) {
	// A queue without a count is not set up on this server: no tile.
	const queues = QUEUES.flatMap((q) => {
		const n = counts[q.key];
		return n === null ? [] : [{ ...q, n }];
	});
	const total = queues.reduce((sum, q) => sum + q.n, 0);
	return (
		<div className="space-y-3">
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
				{queues.map((q) => {
					const { n } = q;
					const busy = n > 0;
					return (
						<Link
							className={cn(
								"group/tile flex min-h-[104px] flex-col justify-between rounded-xl p-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								busy
									? "bg-warning/15 hover:bg-warning/22"
									: "bg-card hover:bg-tint-strong"
							)}
							href={q.href}
							key={q.key}
						>
							<span className="flex items-center justify-between gap-2 text-sm">
								<span className="flex items-center gap-2 font-medium">
									<q.icon
										aria-hidden
										className={cn(
											"size-4",
											busy ? "text-warning" : "text-muted-foreground"
										)}
									/>
									{q.title}
								</span>
								<ArrowRightIcon
									aria-hidden
									className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
								/>
							</span>
							{busy ? (
								<span className="items-baseline-last flex gap-2">
									<span className="font-display font-extrabold text-4xl text-warning tabular-nums leading-none">
										<Num value={n} />
									</span>
									<span className="text-sm">{q.waiting(n)}</span>
								</span>
							) : (
								<span className="text-muted-foreground text-sm">{q.empty}</span>
							)}
						</Link>
					);
				})}
			</div>
			{total === 0 ? (
				<p className="flex items-center gap-2 text-muted-foreground text-sm">
					<CircleCheckIcon aria-hidden className="size-4 text-success" />
					Nothing is waiting for staff right now.
				</p>
			) : null}
		</div>
	);
}
