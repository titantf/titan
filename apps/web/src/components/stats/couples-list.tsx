"use client";

import type { ChatAuthor, Couple, CouplesResponse } from "@hype/contracts/chat";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { HeartIcon } from "lucide-react";

import { AuthorAvatar, AuthorName, LevelPill } from "@/components/chat/author";
import { Num } from "@/components/core/num";
import { RowBadges } from "@/components/player/row-badges";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { RelativeTime } from "@/components/site/relative-time";
import { useEndless } from "@/components/site/use-endless";
import { PlayerMarks } from "@/components/social/player-marks";
import { RoleMarks } from "@/components/social/role-mark";
import { togetherLabel } from "@/components/stats/format";
import { COUPLES_HREF } from "@/config/leaderboard-pages";
import { listHref } from "@/lib/search-query";

/** One name fits its line; clipped sideways only, so hats still show above. */
const NAME = "min-w-0 max-w-full overflow-x-clip text-ellipsis";

/** A partner on one line: the name, and the marks that fit after it. */
function Partner({ author }: { author: ChatAuthor }) {
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<AuthorName author={author} className={NAME} />
			<RowBadges>
				<RoleMarks player={author} />
				<LevelPill author={author} />
				<PlayerMarks player={author} />
			</RowBadges>
		</span>
	);
}

function CouplesTable({ items }: { items: Couple[] }) {
	return (
		<div className="overflow-x-auto rounded-lg bg-card">
			<Table className="text-[13px]">
				<caption className="sr-only">Couple leaderboard</caption>
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className="w-8 text-right">#</TableHead>
						<TableHead>Couple</TableHead>
						<TableHead className="text-right">Score</TableHead>
						<TableHead
							className="hidden text-right md:table-cell"
							title="Time both partners played on the same server"
						>
							Together
						</TableHead>
						<TableHead className="hidden text-right sm:table-cell">
							Since
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((couple) => {
						const [a, b] = couple.partners;
						return (
							<TableRow key={couple.id}>
								<TableCell className="text-right text-muted-foreground tabular-nums">
									<Num value={couple.rank} />
								</TableCell>
								{/* Takes the room the others leave: a long name is cut, not the score. */}
								<TableCell className="w-full min-w-0 max-w-0 overflow-x-clip">
									<div className="flex items-center gap-3">
										<div className="flex shrink-0 items-center gap-1.5">
											<AuthorAvatar author={a} />
											<HeartIcon
												aria-hidden
												className="size-3.5 fill-current text-brand-text"
											/>
											<AuthorAvatar author={b} />
										</div>
										{/* One below the other until both fit side by side. */}
										<span className="flex min-w-0 flex-col lg:flex-row lg:items-center lg:gap-x-1.5">
											<Partner author={a} />
											<span className="text-muted-foreground max-lg:sr-only">
												&
											</span>
											<Partner author={b} />
										</span>
									</div>
								</TableCell>
								<TableCell className="text-right tabular-nums">
									<Num value={couple.score} />
								</TableCell>
								<TableCell className="hidden whitespace-nowrap text-right text-muted-foreground tabular-nums md:table-cell">
									{togetherLabel(couple.seconds)}
								</TableCell>
								<TableCell className="hidden whitespace-nowrap text-right sm:table-cell">
									<RelativeTime
										className="text-muted-foreground"
										date={couple.since}
										withTitle
									/>
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}

/**
 * The couples of the board (#873): the server renders the first page, the next
 * ones load as the end of the list nears the screen.
 */
export function CouplesList({
	first,
	limit,
	view,
}: {
	first: CouplesResponse;
	limit: number;
	/** Search and order, as in the address. */
	view: { q: string | undefined; sort: string | undefined };
}) {
	const { items, lastPage, list } = useEndless<Couple, CouplesResponse>({
		first,
		key: (couple) => couple.id,
		path: "/api/chat/couples",
		query: { ...view, limit },
		queryKey: ["chat", "couples"],
	});
	const next =
		lastPage && lastPage.page < lastPage.pages
			? listHref(COUPLES_HREF, { ...view, page: lastPage.page + 1 })
			: undefined;
	return (
		<>
			<CouplesTable items={items} />
			<InfiniteEnd
				count={items.length}
				nextHref={next}
				noun="couples"
				query={list}
				skeletonClassName="h-12 rounded-lg"
			/>
		</>
	);
}
