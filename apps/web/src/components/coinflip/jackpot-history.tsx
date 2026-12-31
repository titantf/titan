"use client";

import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { Route } from "next";
import { CursorList, useCursorList } from "@/components/casino/cursor-list";
import { priceLine } from "@/components/casino/stake-price";
import { ItemTile } from "@/components/items/item-tile";
import { RelativeTime } from "@/components/site/relative-time";
import { PageThread } from "@/components/social/page-thread";

import { PlayerChip } from "./bits";
import { HistoryRow } from "./history-row";
import { StakeAmount } from "./stake-amount";
import type { CursorPage, JackpotRound } from "./types";
import { useLinkedRound } from "./use-linked-round";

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
	const { isOpen, setOpen } = useLinkedRound(
		list.items.map((r) => r.round),
		list.query
	);
	return (
		<CursorList
			emptyDescription="Finished rounds will show up here."
			emptyTitle="No previous jackpots found"
			errorTitle="Couldn't load the jackpot history"
			list={list}
		>
			{(rounds) => (
				<div className="@container divide-y rounded-lg bg-tint">
					{rounds.map((r) => (
						<Collapsible
							id={`round-${r.round}`}
							key={r.round}
							onOpenChange={(open) => setOpen(r.round, open)}
							open={isOpen(r.round)}
						>
							<HistoryRow
								amount={
									<StakeAmount
										cents={r.sum}
										className="font-sans"
										coins={r.coins}
									/>
								}
								chance={
									r.winnerChance === null
										? null
										: `${r.winnerChance.toFixed(2)}%`
								}
								hash={r.hash}
								hashHref={`/arcade/jackpot/fair?hash=${r.hash}` as Route}
								name={
									<CollapsibleTrigger
										render={
											<button
												className="flex min-w-0 items-center gap-2 text-left"
												type="button"
											/>
										}
									>
										<ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
										<CheckIcon className="size-4 shrink-0 text-success" />
										<span className="truncate font-medium">
											Super Jackpot #{r.round}
										</span>
									</CollapsibleTrigger>
								}
								time={r.endedAt ? <RelativeTime date={r.endedAt} /> : null}
								winner={<PlayerChip player={r.winner} />}
							/>
							<CollapsibleContent>
								<ul className="divide-y border-t bg-muted/20">
									{r.participants.map((p) => (
										<li
											className="flex flex-col gap-2 px-6 py-2 @3xl:flex-row @3xl:items-center"
											key={p.player?.userId ?? p.firstDepositAt}
										>
											<div className="@3xl:w-64">
												<PlayerChip player={p.player} />
											</div>
											<div className="flex flex-1 flex-wrap gap-1">
												{p.items.map((item) => (
													<ItemTile
														extra={priceLine(item)}
														item={item}
														key={item.id}
														size={36}
													/>
												))}
											</div>
											<span className="text-xs tabular-nums">
												<StakeAmount
													cents={p.deposit}
													className="font-sans"
													coins={p.coins}
												/>
												{` · ${p.chance.toFixed(2)}%`}
											</span>
										</li>
									))}
								</ul>
								<div className="border-t bg-muted/20 px-6 py-3">
									<PageThread id={r.round} layout="inline" type="jackpot" />
								</div>
							</CollapsibleContent>
						</Collapsible>
					))}
				</div>
			)}
		</CursorList>
	);
}
