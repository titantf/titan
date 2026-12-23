"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { GiftIcon, HelpCircleIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { docsUrl } from "@/components/core/docs-link";
import { Credits } from "@/components/core/num";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { UserChip } from "./item-tile";
import { RevealDialog } from "./mysterybox-dialogs";
import { BoxArt } from "./mysterybox-pack";
import type {
	BoxContent,
	BuyMysteryboxResult,
	CursorPage,
	Mysterybox,
} from "./types";
import { LoadMore, useCursorList } from "./use-cursor-list";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

/** load_mysteryboxes.php — unsold boxes, newest first, with buy / withdraw. */
export function MysteryboxGrid({
	initial,
}: {
	/** First page from the server; without it the grid loads itself. */
	initial?: CursorPage<Mysterybox>;
}) {
	const { data: me } = useMe();
	const [revealItems, setRevealItems] = useState<BoxContent[] | null>(null);
	const { items: boxes, query } = useCursorList<Mysterybox>({
		initial,
		path: "/api/market/mysteryboxes",
		queryKey: [...MARKET_KEY, "mysteryboxes"],
	});
	const buy = useMarketAction(
		(id: string, attempt) =>
			api.post<BuyMysteryboxResult>(
				`/api/market/mysteryboxes/${id}/buy`,
				undefined,
				attempt
			),
		{ onSuccess: (d) => setRevealItems(d.items), success: () => null }
	);
	const withdraw = useMarketAction(
		(id: string, attempt) =>
			api.delete(`/api/market/mysteryboxes/${id}`, undefined, attempt),
		{
			success: () => "Mystery box withdrawn. Items are back in your inventory.",
		}
	);
	const credits = me?.balances.credits ?? 0;
	const myId = me?.user.id;

	return (
		<div className="space-y-3">
			<Link
				className="inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground"
				href={docsUrl("economy/market#mystery-boxes") as Route}
			>
				<HelpCircleIcon className="size-3.5" />
				What are mystery boxes?
			</Link>
			<QueryState
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<GiftIcon />
							</EmptyMedia>
							<EmptyTitle>No mystery boxes found.</EmptyTitle>
							<EmptyDescription>
								Create one from items in your inventory.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={boxes.length === 0 ? query.error : null}
				errorTitle="Couldn't load mystery boxes"
				isEmpty={boxes.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						<SkeletonList className="h-40" count={3} />
					</div>
				}
			>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{boxes.map((box) => {
						const own = myId === box.seller.userId;
						return (
							<div
								className="box-card arcade-row-in flex flex-col gap-3 rounded-2xl bg-muted/40 p-3"
								key={box.id}
							>
								<div className="flex gap-3">
									<BoxArt shaking={buy.isPending && buy.variables === box.id} />
									<div className="min-w-0 flex-1 space-y-1">
										<p className="truncate font-medium">{box.name}</p>
										<div className="flex items-center gap-2 text-muted-foreground text-xs">
											<UserChip user={box.seller} />
											<span>·</span>
											<span>
												<RelativeTime date={box.createdAt} />
											</span>
										</div>
										<Badge variant="outline">
											{box.itemCount} {box.itemCount === 1 ? "item" : "items"}
										</Badge>
									</div>
								</div>
								{box.message ? (
									<p className="line-clamp-3 whitespace-pre-line text-muted-foreground text-sm">
										{box.message}
									</p>
								) : null}
								<div className="mt-auto flex gap-2">
									{me ? (
										<ConfirmButton
											className="flex-1"
											confirmLabel="Buy"
											description={
												<>
													<CurrencyAmount
														amount={box.price}
														currency="credits"
													/>{" "}
													will be taken from your balance for {box.itemCount}{" "}
													hidden {box.itemCount === 1 ? "item" : "items"}.
												</>
											}
											disabled={own || credits < box.price || buy.isPending}
											onConfirm={() => buy.mutate(box.id)}
											size="sm"
											title={`Buy the mystery box "${box.name}"?`}
											variant="default"
										>
											<span className="inline-flex items-center">
												Buy (
												<CreditsIcon className="mx-0.5 size-3.5 scale-100" />
												<Credits cents={box.price} />)
											</span>
										</ConfirmButton>
									) : (
										<Link
											className={buttonVariants({
												className: "flex-1",
												size: "sm",
											})}
											href="/login"
										>
											<span className="inline-flex items-center">
												Login to Buy (
												<CreditsIcon className="mx-0.5 size-3.5 scale-100" />
												<Credits cents={box.price} />)
											</span>
										</Link>
									)}
									{own ? (
										<Button
											disabled={withdraw.isPending}
											onClick={() => withdraw.mutate(box.id)}
											size="sm"
											variant="outline"
										>
											Withdraw
										</Button>
									) : null}
								</div>
							</div>
						);
					})}
				</div>
				<LoadMore query={query} />
			</QueryState>
			<RevealDialog
				items={revealItems}
				onOpenChange={(open) => {
					if (!open) {
						setRevealItems(null);
					}
				}}
			/>
		</div>
	);
}
