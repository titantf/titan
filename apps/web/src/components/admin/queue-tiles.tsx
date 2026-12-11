"use client";

import type { StaffQueueKey, StaffQueues } from "@hype/contracts/staff-queues";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	ArrowRightIcon,
	BookOpenIcon,
	CalendarIcon,
	CircleCheckIcon,
	MapIcon,
	TicketIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { SkeletonOf } from "@/components/site/skullet";
import { formatNumber } from "@/lib/format";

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
		empty: "No open requests",
		href: "/admin/servers/maps",
		icon: MapIcon,
		key: "mapRequests",
		title: "Map requests",
		waiting: (n) => (n === 1 ? "request to answer" : "requests to answer"),
	},
	{
		empty: "No articles to review",
		href: "/admin/support/help",
		icon: BookOpenIcon,
		key: "helpArticles",
		title: "Help articles",
		waiting: (n) => (n === 1 ? "article to review" : "articles to review"),
	},
];

/** Layout only, never shown: two busy queues and two quiet ones. */
const SAMPLE_QUEUES: StaffQueues = {
	events: 0,
	helpArticles: 0,
	mapRequests: 4,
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
			<p className="bg-card text-muted-foreground rounded-xl p-4 text-sm">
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
	const total = QUEUES.reduce((sum, q) => sum + counts[q.key], 0);
	return (
		<div className="space-y-3">
			<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				{QUEUES.map((q) => {
					const n = counts[q.key];
					const busy = n > 0;
					return (
						<Link
							className={cn(
								"group/tile focus-visible:ring-ring flex min-h-[104px] flex-col justify-between rounded-xl p-4 transition-colors outline-none focus-visible:ring-2",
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
									className="text-muted-foreground size-4 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
								/>
							</span>
							{busy ? (
								<span className="flex items-baseline gap-2">
									<span className="font-display text-warning text-4xl leading-none font-extrabold tabular-nums">
										{formatNumber(n)}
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
				<p className="text-muted-foreground flex items-center gap-2 text-sm">
					<CircleCheckIcon aria-hidden className="text-success size-4" />
					Nothing is waiting for staff right now.
				</p>
			) : null}
		</div>
	);
}
