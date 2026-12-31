"use client";

import { WON_WHO, type WonWho } from "@hype/contracts/casino-history";
import { Badge } from "@hype/ui/components/badge";
import { Card, CardContent } from "@hype/ui/components/card";
import Link from "next/link";
import { Credits, Num } from "@/components/core/num";
import { ItemStrip } from "@/components/items/item-tile";
import { RememberedList } from "@/components/site/remembered-list";
import { NewHere, SectionVisit } from "@/components/site/section-visit";
import { useMe } from "@/hooks/use-me";
import { CursorList, useCursorList } from "./cursor-list";
import { countLabel, formatDateTime, padTicket } from "./format";
import {
	HistoryControls,
	type HistoryFilter,
	historyNoMatches,
	useHistoryView,
} from "./history-controls";
import { RoundPlayersToggle } from "./lottery-players";
import { RoundComments } from "./round-comments";
import { RoundPlayer } from "./round-player";
import { priceLine } from "./stake-price";
import type { LotteryHistoryItem } from "./types";

const PATH = "/arcade/lottery/history";

/** Lotteries the signed-in player won (`?who=won`). */
const WHO: HistoryFilter<WonWho> = {
	allLabel: "Every winner",
	label: "Winner",
	options: WON_WHO,
	param: "who",
};

/** Who won, at the end of the row; on a phone a winner has a line of their own. */
function LotteryOutcome({ lottery }: { lottery: LotteryHistoryItem }) {
	if (!lottery.winner) {
		return (
			<span className="ml-auto text-muted-foreground text-sm">
				{lottery.rolledOver ? "No tickets, rolled over" : "No winner"}
			</span>
		);
	}
	return (
		<span className="flex items-center gap-2 text-sm max-sm:order-2 sm:ml-auto">
			<RoundPlayer player={lottery.winner} />
			{lottery.winningTicket ? (
				<Badge className="tabular-nums" variant="outline">
					{padTicket(lottery.winningTicket)}
				</Badge>
			) : null}
		</span>
	);
}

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
		<RememberedList choices="who sort" className="block" name="lottery-history">
			<div className="space-y-4">
				<HistoryControls
					filter={WHO}
					noun={["lottery", "lotteries"]}
					path={PATH}
					placeholder="Winner, SteamID or #number"
					showFilter={Boolean(me)}
					total={list.first?.total}
					view={view}
				/>
				<SectionVisit section="lottery">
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
													<NewHere className="ml-2 align-middle" id={l.id} />
												</span>
												<span className="inline-flex items-center gap-1 tabular-nums">
													<Credits cents={l.pot} />
												</span>
												<span className="text-muted-foreground text-xs max-sm:order-1">
													{l.endedAt ? formatDateTime(l.endedAt) : ""} ·{" "}
													{countLabel(l.ticketCount, "ticket", "tickets")}
												</span>
												<LotteryOutcome lottery={l} />
											</div>
											{l.items.length > 0 ? (
												<ItemStrip
													extraOf={priceLine}
													items={l.items}
													max={24}
												/>
											) : null}
											<RoundPlayersToggle lotteryId={l.id} number={l.number} />
											<RoundComments number={l.number} type="lottery" />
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
				</SectionVisit>
			</div>
		</RememberedList>
	);
}
