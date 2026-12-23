"use client";

import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { CursorList, useCursorList } from "@/components/casino/cursor-list";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";

import { ItemTile, Mono, PlayerChip } from "./bits";
import type { CursorPage, JackpotRound } from "./types";

/** Ended Super Jackpot rounds (legacy load_superjackpot_history.php), cursor-paginated. */
export function JackpotHistory({
	initial,
}: {
	initial: CursorPage<JackpotRound> | null;
}) {
	const list = useCursorList<JackpotRound>({
		initial,
		path: "/api/coinflip/jackpot/history",
		queryKey: ["coinflip", "jackpot", "history"],
	});
	return (
		<CursorList
			emptyDescription="Finished rounds will show up here."
			emptyTitle="No previous jackpots found"
			errorTitle="Couldn't load the jackpot history"
			list={list}
		>
			{(rounds) => (
				<div className="divide-y rounded-lg bg-tint">
					{rounds.map((r) => (
						<Collapsible id={`round-${r.round}`} key={r.round}>
							<div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
								<CollapsibleTrigger
									render={
										<button
											className="flex items-center gap-2 text-left sm:w-56"
											type="button"
										/>
									}
								>
									<ChevronDownIcon className="size-4 text-muted-foreground" />
									<CheckIcon className="size-4 text-success" />
									<span className="font-medium">Super Jackpot #{r.round}</span>
								</CollapsibleTrigger>
								<span className="inline-flex items-center gap-1 font-mono tabular-nums sm:w-28">
									<CreditsIcon className="size-4" />
									<Credits cents={r.sum} />
								</span>
								<Link
									className="min-w-0 flex-1 truncate text-muted-foreground hover:underline"
									href={`/arcade/jackpot/fair?hash=${r.hash}` as Route}
								>
									{r.hash ? <Mono>{r.hash}</Mono> : "Error fetching hash"}
								</Link>
								<div className="flex items-center gap-2 sm:w-64 sm:justify-end">
									<PlayerChip player={r.winner} />
									{r.winnerChance === null ? null : (
										<span className="font-mono text-muted-foreground text-xs">
											{r.winnerChance.toFixed(2)}%
										</span>
									)}
									<span className="text-muted-foreground text-xs">
										{r.endedAt ? <RelativeTime date={r.endedAt} /> : null}
									</span>
								</div>
							</div>
							<CollapsibleContent>
								<ul className="divide-y border-t bg-muted/20">
									{r.participants.map((p) => (
										<li
											className="flex flex-col gap-2 px-6 py-2 sm:flex-row sm:items-center"
											key={p.player?.userId ?? p.firstDepositAt}
										>
											<div className="sm:w-48">
												<PlayerChip player={p.player} />
											</div>
											<div className="flex flex-1 flex-wrap gap-1">
												{p.items.map((item) => (
													<ItemTile item={item} key={item.id} />
												))}
											</div>
											<span className="font-mono text-xs tabular-nums">
												<Credits cents={p.deposit} /> · {p.chance.toFixed(2)}%
											</span>
										</li>
									))}
								</ul>
							</CollapsibleContent>
						</Collapsible>
					))}
				</div>
			)}
		</CursorList>
	);
}
