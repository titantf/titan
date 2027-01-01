"use client";

import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { Credits, Num } from "@/components/core/num";
import { pressRowLink } from "@/components/core/row-link";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { ItemStrip } from "@/components/items/item-tile";
import { NewHere, useNewIds } from "@/components/site/section-visit";
import { CommentCount } from "@/components/social/comment-count";
import { newFirst } from "@/hooks/use-news";
import { formatNumber } from "@/lib/format";
import { Countdown } from "./countdown";
import { JoinGiveawayButton } from "./join-giveaway-button";
import { priceLine } from "./stake-price";
import type { GiveawayRow } from "./types";
import { UserChip } from "./user-chip";

/** When an active giveaway ends; who won an ended one, or where its items went. */
export function Outcome({ ended, row }: { ended?: boolean; row: GiveawayRow }) {
	if (!ended) {
		return <Countdown to={row.endsAt} />;
	}
	if (row.returnedToHost) {
		return (
			<span className="text-muted-foreground text-xs">
				{row.fromPool ? "Returned to the prize pool" : "Returned to host"}
			</span>
		);
	}
	return <UserChip user={row.winner} />;
}

function GiveawayTitle({
	className,
	row,
}: {
	className?: string;
	row: GiveawayRow;
}) {
	return (
		<div className={cn("flex items-center gap-2", className)}>
			<span className="@max-5xl:line-clamp-2 min-w-0 @5xl:truncate">
				<Link
					className="hover:underline"
					data-row-link=""
					href={`/arcade/giveaways/${row.id}` as Route}
				>
					<span className="text-muted-foreground">#{row.number}</span>{" "}
					{row.title}
				</Link>
				<NewHere className="ml-1.5" id={row.id} />
			</span>
			{row.guild ? <GuildOnlyMark /> : null}
			<CommentCount value={row.commentCount} />
		</div>
	);
}

/** What a number in a phone's row is; in a wide list the column head says it. */
function PhoneLabel({ children }: { children: string }) {
	return (
		<span className="@5xl:hidden font-sans text-muted-foreground">
			{children}{" "}
		</span>
	);
}

/**
 * Giveaways, on their own page and on the page of a guild. A table where it
 * has the room. In a narrower list (phones and tablets) each giveaway is a
 * block: title, host and Join, then all its items, then the numbers, so
 * nothing is off the side.
 */
export function GiveawayTable({
	rows,
	ended,
}: {
	rows: GiveawayRow[];
	ended?: boolean;
}) {
	const newIds = useNewIds();
	return (
		<div className="@container">
			<Table className="@max-5xl:block">
				<TableHeader className="@max-5xl:hidden">
					<TableRow>
						<TableHead className="pl-6">Host</TableHead>
						<TableHead>Title</TableHead>
						<TableHead>Items</TableHead>
						<TableHead className="text-right">Value</TableHead>
						<TableHead className="text-right">Entries</TableHead>
						<TableHead className="pr-6 text-right">
							{ended ? "Winner" : "Ends in"}
						</TableHead>
						{ended ? null : (
							<TableHead className="pr-6">
								<span className="sr-only">Join</span>
							</TableHead>
						)}
					</TableRow>
				</TableHeader>
				<TableBody className="@max-5xl:block">
					{newFirst(rows, (g) => newIds.has(g.id)).map((g) => (
						<TableRow
							className="@max-5xl:flex cursor-pointer @max-5xl:flex-wrap @max-5xl:items-center @max-5xl:gap-x-3 @max-5xl:gap-y-2.5 @max-5xl:px-4 @max-5xl:py-3.5"
							key={g.id}
							onClick={pressRowLink}
						>
							<TableCell className="@max-5xl:min-w-0 @max-5xl:flex-1 @max-5xl:p-0 pl-6">
								<GiveawayTitle
									className="mb-2 @5xl:hidden whitespace-normal"
									row={g}
								/>
								<UserChip user={g.host} />
							</TableCell>
							<TableCell className="@max-5xl:hidden max-w-64">
								<GiveawayTitle row={g} />
							</TableCell>
							<TableCell className="@max-5xl:order-2 @max-5xl:basis-full @max-5xl:p-0">
								<ItemStrip extraOf={priceLine} items={g.items} max={6} />
							</TableCell>
							<TableCell className="@max-5xl:order-3 @max-5xl:p-0 text-right font-mono tabular-nums">
								<span className="inline-flex items-center gap-1">
									<Credits cents={g.pot} />
								</span>
							</TableCell>
							<TableCell className="@max-5xl:order-3 @max-5xl:p-0 text-right font-mono tabular-nums">
								<PhoneLabel>Entries</PhoneLabel>
								<Num value={g.entryCount} />
								{g.maxEntries > 0 ? ` / ${formatNumber(g.maxEntries)}` : ""}
							</TableCell>
							<TableCell
								className={cn(
									"@max-5xl:order-3 @max-5xl:flex @max-5xl:min-w-0 @max-5xl:items-center @max-5xl:gap-2.5 @max-5xl:p-0 pr-6 text-right",
									ended ? "@max-5xl:basis-full" : "@max-5xl:gap-1"
								)}
							>
								<PhoneLabel>{ended ? "Winner" : "Ends in"}</PhoneLabel>
								<Outcome ended={ended} row={g} />
							</TableCell>
							{ended ? null : (
								<TableCell
									className="@max-5xl:order-1 @max-5xl:p-0 pr-6 text-right"
									onClick={(event) => event.stopPropagation()}
								>
									<JoinGiveawayButton giveaway={g} size="sm" />
								</TableCell>
							)}
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
