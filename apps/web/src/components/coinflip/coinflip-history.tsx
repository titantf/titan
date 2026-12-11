"use client";

import { Button } from "@hype/ui/components/button";
import { CheckIcon, EyeIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { CursorList, useCursorList } from "@/components/casino/cursor-list";
import { CreditsIcon } from "@/components/core/currency-icon";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCredits } from "@/lib/format";

import { Mono, PlayerChip, SideDot } from "./bits";
import type { CoinflipSummary, CursorPage } from "./types";

/** Ended coinflips (legacy load_coinflips_history.php), cursor-paginated. */
export function CoinflipHistory({
	initial,
}: {
	initial: CursorPage<CoinflipSummary> | null;
}) {
	const list = useCursorList<CoinflipSummary>({
		initial,
		path: "/api/coinflip/coinflips/history",
		queryKey: ["coinflip", "history"],
	});
	return (
		<CursorList
			emptyDescription="Closed flips will show up here."
			emptyTitle="No finished coinflips"
			errorTitle="Couldn't load the coinflip history"
			list={list}
		>
			{(items) => (
				<ul className="divide-y rounded-lg border">
					{items.map((cf) => (
						<li
							className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"
							key={cf.id}
						>
							<div className="flex items-center gap-2 sm:w-48">
								<CheckIcon className="text-success size-4" />
								<span className="font-medium">Coinflip #{cf.number}</span>
							</div>
							<span className="inline-flex items-center gap-1 font-mono tabular-nums sm:w-28">
								<CreditsIcon className="size-4" />
								{formatCredits(cf.total)}
							</span>
							<Link
								className="text-muted-foreground min-w-0 truncate hover:underline sm:max-w-[16ch]"
								href={`/arcade/coinflips/fair?hash=${cf.hash}` as Route}
								title={cf.hash}
							>
								<Mono>{cf.hash}</Mono>
							</Link>
							<div className="flex min-w-0 flex-1 items-center gap-2 sm:justify-end">
								{cf.winningSide ? <SideDot side={cf.winningSide} /> : null}
								<PlayerChip player={cf.winner} />
								<span className="text-muted-foreground shrink-0 text-xs whitespace-nowrap">
									{cf.endedAt ? <RelativeTime date={cf.endedAt} /> : null}
								</span>
								<Button
									aria-label={`View coinflip #${cf.number}`}
									nativeButton={false}
									render={
										<Link href={`/arcade/coinflips/${cf.number}` as Route} />
									}
									size="icon-sm"
									variant="ghost"
								>
									<EyeIcon />
								</Button>
							</div>
						</li>
					))}
				</ul>
			)}
		</CursorList>
	);
}
