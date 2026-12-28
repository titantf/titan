"use client";

// One trade, laid out the way TF2 Outpost did it: who and when on a bar,
// then one row that reads left to right: the items they have, the arrow, the
// items they want. Their notes sit under it, and under the notes the
// comments, closed until the count is pressed. When the row is too long the
// arrow and the wanted items move to the next line together.

import { type Listing, tradeOfferPartner } from "@hype/contracts/tf2-trading";
import { ITEMS_GONE_LABEL } from "@hype/contracts/trade-close";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowRightIcon,
	BookmarkIcon,
	FlagIcon,
	LinkIcon,
	MessageSquareIcon,
} from "lucide-react";
import { useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { NewHere } from "@/components/site/section-visit";
import { useIsSample } from "@/components/site/skullet";
import {
	type CommentsData,
	commentsQuery,
	pageThread,
} from "@/components/social/comment-query";
import { PageThread } from "@/components/social/page-thread";
import { TradeScore } from "@/components/trade-reputation/trade-score";
import { outpostTradeHref } from "@/config/outpost-pages";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";
import { SideTotal } from "./item-price";
import { ReportDialog } from "./report-dialog";
import { TradeItem, TradeSide, WantTile } from "./trade-items";
import { KindBadge } from "./trade-kind";
import { TradeAutoBump, TradeOwnerActions } from "./trade-owner-actions";
import { TraderChip } from "./trader-chip";
import type { Bookmarks } from "./use-bookmarks";

const STATE_CHIP =
	"inline-flex h-6 items-center rounded-full bg-tint-strong px-2.5 font-medium text-muted-foreground text-xs";

async function copyTradeLink(id: string) {
	try {
		await navigator.clipboard.writeText(
			`${window.location.origin}${outpostTradeHref(id)}`
		);
		toast.success("Link copied.");
	} catch {
		toast.error("Your browser didn't let the page copy the link.");
	}
}

/** A want's key in its row: wants have no id of their own. */
function wantKey(want: Listing["wants"][number], index: number): string {
	return want.kind === "item"
		? `item-${want.item.spec.defindex}-${index}`
		: `${want.kind}-${index}`;
}

/** The items of the wants, as the total of the side counts them. */
const wantedLines = (wants: Listing["wants"]) =>
	wants.flatMap((want) =>
		want.kind === "item"
			? [{ price: want.item.price, quantity: want.quantity }]
			: []
	);

/** How many comments the open list has; undefined while some are not in it. */
const shownCount = (comments: CommentsData | undefined) =>
	comments?.nextCursor ? undefined : comments?.items.length;

/** Says that a trade is closed or hidden; nothing on an open one. */
function StateChips({ listing }: { listing: Listing }) {
	return (
		<>
			{listing.status === "closed" ? (
				<span className={STATE_CHIP}>
					{listing.closedReason === "items_gone" ? ITEMS_GONE_LABEL : "Closed"}
				</span>
			) : null}
			{listing.hidden ? (
				<span className={STATE_CHIP}>
					Hidden by a moderator
					{listing.hiddenReason ? `: ${listing.hiddenReason}` : ""}
				</span>
			) : null}
		</>
	);
}

export function TradeRow({
	bookmarks,
	listing,
	meId,
	talking: talkingAtFirst = false,
}: {
	bookmarks: Bookmarks;
	listing: Listing;
	/** The signed-in trader's id; null signed out. */
	meId: string | null;
	/** Opens with the comments shown (a trade on its own page). */
	talking?: boolean;
}) {
	const [talking, setTalking] = useState(talkingAtFirst);
	const [reporting, setReporting] = useState(false);
	const mine = meId !== null && listing.owner.id === meId;
	const live = listing.status !== "closed";
	const bookmarked = bookmarks.has(listing.id);
	const threadId = `thread-${listing.id}`;
	const sample = useIsSample();
	// While they are open the button counts what is shown, a new one too.
	const { data: comments } = useQuery({
		...commentsQuery(pageThread("trade", listing.id)),
		enabled: talking && !sample,
	});
	const commentCount = shownCount(comments) ?? listing.commentCount;
	// Only a link Steam itself wrote is ever offered as a link.
	const offerUrl = tradeOfferPartner(listing.tradeOfferUrl)
		? listing.tradeOfferUrl
		: null;

	return (
		<article
			aria-label={`Trade by ${listing.owner.name}`}
			className="rounded-xl bg-card"
		>
			{/* Its own corners, not a cut on the card: a hat stands out above it. */}
			<header className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-xl bg-tint px-3 py-2 sm:px-4">
				<KindBadge kind="tf2" />
				<NewHere id={listing.id} />
				<TraderChip trader={listing.owner} />
				<TradeScore steamId={listing.owner.steamId} />
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={listing.bumpedAt}
					prefix="Bumped"
					withTitle
				/>
				<StateChips listing={listing} />
				<span className="ml-auto flex items-center gap-1.5">
					<Button
						aria-label="Copy the link of this trade"
						onClick={() => copyTradeLink(listing.id)}
						size="icon-sm"
						title="Copy link"
						variant="ghost"
					>
						<LinkIcon aria-hidden />
					</Button>
					{meId !== null && !mine ? (
						<Button
							aria-label="Report this trade"
							onClick={() => setReporting(true)}
							size="icon-sm"
							title="Report"
							variant="ghost"
						>
							<FlagIcon aria-hidden />
						</Button>
					) : null}
					<Button
						aria-label="Bookmark"
						aria-pressed={bookmarked}
						className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
						onClick={() => bookmarks.toggle(listing.id)}
						size="icon-sm"
						title={bookmarked ? "Remove bookmark" : "Bookmark"}
						variant="secondary"
					>
						<BookmarkIcon
							aria-hidden
							fill={bookmarked ? "currentColor" : "none"}
						/>
					</Button>
					{mine ? <TradeOwnerActions listing={listing} /> : null}
					{!mine && live && offerUrl ? (
						<a
							className={buttonVariants({ size: "sm" })}
							href={offerUrl}
							rel="noopener noreferrer"
							target="_blank"
						>
							Send offer
						</a>
					) : null}
				</span>
			</header>
			<div className="space-y-3 p-3 sm:p-4">
				<div className="flex flex-wrap items-start gap-x-3 gap-y-2">
					<TradeSide
						name="Has"
						total={
							<SideTotal
								lines={listing.haves.map(({ price }) => ({
									price,
									quantity: 1,
								}))}
							/>
						}
					>
						{listing.haves.map((item) => (
							<TradeItem item={item} key={item.assetId} />
						))}
					</TradeSide>
					<div className="flex min-w-0 items-start gap-3">
						{/* As tall as a tile, so the arrow points at the pictures. */}
						<span
							aria-hidden
							className="flex h-14 shrink-0 items-center sm:h-16"
						>
							<span className="flex size-9 items-center justify-center rounded-full bg-brand text-brand-foreground">
								<ArrowRightIcon className="size-5" />
							</span>
						</span>
						<TradeSide
							name="Wants"
							total={
								<SideTotal
									lines={wantedLines(listing.wants)}
									offers={listing.wants.some((want) => want.kind === "offers")}
								/>
							}
						>
							{listing.wants.map((want, index) => (
								<WantTile key={wantKey(want, index)} want={want} />
							))}
						</TradeSide>
					</div>
				</div>
				{listing.note ? (
					<p className="whitespace-pre-line break-words text-sm">
						{listing.note}
					</p>
				) : null}
				{mine ? <TradeAutoBump listing={listing} /> : null}
				<button
					aria-controls={talking ? threadId : undefined}
					aria-expanded={talking}
					className={cn(
						"inline-flex items-center gap-1.5 rounded-md font-medium text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
						talking && "text-foreground"
					)}
					data-tap=""
					onClick={() => setTalking(!talking)}
					type="button"
				>
					<MessageSquareIcon aria-hidden className="size-4" />
					{commentCount === 0 ? "Comment" : countLabel(commentCount, "comment")}
				</button>
				{talking && !sample ? (
					<div id={threadId}>
						<PageThread
							closed={!live || listing.hidden}
							id={listing.id}
							layout="inline"
							type="trade"
						/>
					</div>
				) : null}
			</div>
			{reporting ? (
				<ReportDialog
					onOpenChange={setReporting}
					open={reporting}
					postId={listing.id}
				/>
			) : null}
		</article>
	);
}
