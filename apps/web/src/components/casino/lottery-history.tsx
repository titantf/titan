"use client";

import { WON_WHO, type WonWho } from "@hype/contracts/casino-history";
import { Badge } from "@hype/ui/components/badge";
import { Card, CardContent } from "@hype/ui/components/card";
import Link from "next/link";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { useMe } from "@/hooks/use-me";
import { CursorList, useCursorList } from "./cursor-list";
import { formatDateTime, padTicket } from "./format";
import {
	HistoryControls,
	type HistoryFilter,
	historyNoMatches,
	useHistoryView,
} from "./history-controls";
import { ItemStrip } from "./item-tile";
import type { LotteryHistoryItem } from "./types";
import { UserChip } from "./user-chip";

const PATH = "/arcade/lottery/history";

/** Lotteries the signed-in player won (`?who=won`). */
const WHO: HistoryFilter<WonWho> = {
	allLabel: "Every winner",
	label: "Winner",
	options: WON_WHO,
	param: "who",
};

/**
 * Drawn lotteries, newest or oldest first, searchable by winner (name or
 * SteamID) or lottery number; signed in, "Won by me" keeps your wins.
 */
export function LotteryHistory() {
	const { data: me } = useMe();
	const view = useHistoryView(WHO);
	const list = useCursorList<LotteryHistoryItem>({
		limit: 15,
		params: view.api,
		path: "/api/casino/lottery/history",
		queryKey: ["casino", "lottery", "history", ...view.key, me?.user.id],
	});
	return (
		<div className="space-y-4">
			<HistoryControls
				filter={WHO}
				noun={["lottery", "lotteries"]}
				path={PATH}
				placeholder="Search by winner, SteamID or #lottery number"
				showFilter={Boolean(me)}
				total={list.first?.total}
				view={view}
			/>
			<CursorList
				emptyDescription="Finished lotteries show up here."
				emptyState={historyNoMatches(view, "lotteries", PATH)}
				emptyTitle="No previous lotteries found"
				errorTitle="Couldn't load the lottery history"
				list={list}
				skeletonClassName="h-24"
			>
				{(items) => (
					<div className="space-y-2">
						{items.map((l) => (
							<Card key={l.id} size="sm">
								<CardContent className="space-y-3">
									<div className="flex flex-wrap items-center gap-3">
										<span className="font-medium">
											Lottery #<Num value={l.number} />
										</span>
										<span className="inline-flex items-center gap-1 tabular-nums">
											<CreditsIcon className="size-3.5" />
											<Credits cents={l.pot} />
										</span>
										<span className="text-muted-foreground text-xs">
											{l.endedAt ? formatDateTime(l.endedAt) : ""} ·{" "}
											<Num value={l.ticketCount} /> tickets
										</span>
										<span className="ml-auto flex items-center gap-2 text-sm">
											{l.winner ? (
												<>
													<UserChip user={l.winner} />
													{l.winningTicket ? (
														<Badge className="tabular-nums" variant="outline">
															{padTicket(l.winningTicket)}
														</Badge>
													) : null}
												</>
											) : (
												<span className="text-muted-foreground">
													{l.rolledOver
														? "No tickets, rolled over"
														: "No winner"}
												</span>
											)}
										</span>
									</div>
									{l.items.length > 0 ? (
										<ItemStrip items={l.items} max={24} />
									) : null}
									{l.serverSeed ? (
										<Link
											className="block break-all text-muted-foreground text-xs tabular-nums hover:underline"
											href={`/arcade/lottery/fair?hash=${l.serverSeedHash}`}
										>
											Verify {l.serverSeedHash}
										</Link>
									) : null}
								</CardContent>
							</Card>
						))}
					</div>
				)}
			</CursorList>
		</div>
	);
}
