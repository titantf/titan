"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { TRADE_POST_OFFERS_SHOWN } from "@hype/contracts/trade-post-limits";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { UserChip as PlayerChip } from "@/components/core/user-chip";
import { ViewerDate } from "@/components/core/viewer-date";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { TodoMark } from "@/components/site/section-count";
import { TradeScore } from "@/components/trade-reputation/trade-score";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import type { TradeStatus } from "../types";
import { UserChip } from "../user-chip";
import { BOARD_HREF } from "./board-query";
import {
	OfferAction,
	OwnerActions,
	ReportPost,
	ShareLink,
	StaffClose,
} from "./post-actions";
import { PostCard, PostHalves, PostState } from "./post-card";
import { allStopped } from "./post-total";
import {
	POSTS_KEY,
	type TradePost,
	type TradePostDetail,
	type TradePostHasItem,
	type TradePostOffer,
} from "./types";

const OFFER_STATUS: Record<TradeStatus, string> = {
	accepted: "Accepted",
	cancelled: "Cancelled by the sender",
	declined: "Declined",
	expired: "Expired",
	invalid: "No longer valid",
	pending: "Waiting for your answer",
};

/** Why an item of the Has side is not on offer any more, behind its name. */
function offNote({ gone, stopped }: TradePostHasItem): string {
	if (gone) {
		return " (no longer has this item)";
	}
	return stopped ? " (can't be traded any more)" : "";
}

/** The names behind the tiles, as text (tiles alone need a hover). */
function ItemNames({ post }: { post: TradePost }) {
	const has = post.has.items;
	const wants = post.wants.filter((w) => w.kind === "item");
	if (has.length + wants.length === 0) {
		return null;
	}
	return (
		<div className="grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
			{has.length > 0 ? (
				<ul aria-label="Items on the Has side" className="space-y-0.5">
					{has.map((entry) => (
						<li
							className={
								entry.gone || entry.stopped
									? "text-muted-foreground"
									: undefined
							}
							key={entry.inventoryItemId}
						>
							{entry.item
								? `${entry.item.quality} ${plainText(entry.item.name)}`
								: "Unknown item"}
							{entry.item?.type ? (
								<span className="text-muted-foreground">
									{" "}
									{itemTypeName(entry.item.type)}
								</span>
							) : null}
							{offNote(entry)}
						</li>
					))}
				</ul>
			) : (
				<span />
			)}
			{wants.length > 0 ? (
				<ul aria-label="Items on the Wants side" className="space-y-0.5">
					{wants.map((want, i) => (
						<li key={want.item?.id ?? `unknown-${String(i)}`}>
							{want.item
								? `${want.item.quality} ${plainText(want.item.name)}`
								: "Unknown item"}
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** Offers made from the post, for its owner. */
function OffersReceived({
	offers,
	waiting,
}: {
	offers: TradePostOffer[];
	/** How many wait for an answer, also those the list has no room for. */
	waiting: number;
}) {
	const full = offers.length >= TRADE_POST_OFFERS_SHOWN;
	return (
		<section
			aria-labelledby="post-offers"
			className="space-y-3 rounded-xl bg-card p-4"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="font-semibold" id="post-offers">
					Offers on this post
				</h2>
				<span className="text-muted-foreground text-sm tabular-nums">
					{offers.length === 0
						? "None yet"
						: `${full ? "Latest " : ""}${countLabel(offers.length, "offer")}, ${waiting} waiting`}
				</span>
			</div>
			{offers.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					When someone makes an offer from this post it shows here and in your
					trade offers. Bump the post to put it back on top of the board.
				</p>
			) : (
				<ul className="space-y-1">
					{offers.map((offer) => (
						<li
							className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-tint px-3 py-2 text-sm"
							key={offer.id}
						>
							<UserChip user={offer.sender} />
							<TradeScore always steamId={offer.sender.steamId} />
							<span
								className={
									offer.status === "pending"
										? "font-medium text-brand-text"
										: "text-muted-foreground"
								}
							>
								{OFFER_STATUS[offer.status]}
							</span>
							<RelativeTime
								className="text-muted-foreground text-xs"
								date={offer.createdAt}
							/>
							<span className="ml-auto inline-flex items-center gap-1.5">
								<Link
									className="text-sm underline underline-offset-2"
									href={
										offer.status === "pending" ? "/trading" : "/trading/history"
									}
								>
									{offer.status === "pending"
										? `Answer offer #${offer.ref}`
										: `Offer #${offer.ref} in history`}
								</Link>
								<TodoMark id={offer.id} kinds={["trade-offer"]} />
							</span>
						</li>
					))}
				</ul>
			)}
			{full ? (
				<p className="text-muted-foreground text-sm">
					Offers that wait for your answer come first. The rest are in your{" "}
					<Link
						className="underline underline-offset-2"
						href={waiting > offers.length ? "/trading" : "/trading/history"}
					>
						{waiting > offers.length ? "trade offers" : "trade history"}
					</Link>
					.
				</p>
			) : null}
		</section>
	);
}

function OpenChip() {
	return (
		<span className="inline-flex h-6 items-center rounded-full bg-success/15 px-2.5 font-medium text-success text-xs">
			Open
		</span>
	);
}

function statusLine(
	open: boolean,
	stopped: boolean,
	allowOffers: boolean
): string {
	if (!open) {
		return "This post is no longer on the board.";
	}
	if (stopped) {
		return "Nothing on this post can be traded any more.";
	}
	return allowOffers
		? "Open to offers. Nothing on this post is held: items and currency only move when the poster accepts a trade offer."
		: "Offers from this post are off. Nothing on it is held.";
}

/**
 * One trade post: the two halves in full, the notes, what the viewer can do
 * (make an offer, share, report; bump, edit, close and the offers for the
 * owner; close with a reason for staff) and the poster's other open posts.
 */
export function PostDetail({
	initial,
	similar,
}: {
	initial: TradePostDetail;
	similar: TradePost[];
}) {
	const { data } = useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<TradePostDetail>(`/api/market/posts/${initial.post.id}`),
		queryKey: [...POSTS_KEY, "detail", initial.post.id],
	});
	const { post } = data;
	const open = post.status === "open";
	const stopped = open && allStopped(post.has);
	return (
		<PageContainer className="space-y-4">
			<BackLink href={BOARD_HREF as Route}>The Outpost</BackLink>
			<PageHeader
				badge={
					<>
						{open && !stopped ? <OpenChip /> : <PostState post={post} />}
						{post.guildOnly ? <GuildOnlyMark /> : null}
					</>
				}
				className="pb-0"
				description={statusLine(open, stopped, post.allowOffers)}
				title="Trade post"
			/>
			{data.staffReason ? (
				<Alert>
					<AlertTitle>A moderator closed this post</AlertTitle>
					<AlertDescription>Reason: {data.staffReason}</AlertDescription>
				</Alert>
			) : null}
			<div className="space-y-4 rounded-xl bg-card p-3 sm:p-4">
				<PostHalves all post={post} size="lg" />
				<ItemNames post={post} />
				{post.notes ? (
					<p className="whitespace-pre-line break-words text-[15px]">
						{post.notes}
					</p>
				) : null}
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
					<PlayerChip className="text-foreground" user={post.user} />
					<TradeScore always steamId={post.user.steamId} />
					<RelativeTime date={post.createdAt} prefix="Posted" withTitle />
					<RelativeTime date={post.bumpedAt} prefix="Bumped" withTitle />
					{open ? (
						<span className="inline-flex items-center gap-1.5">
							Expires <ViewerDate at={post.expiresAt} />
							<TodoMark id={post.id} kinds={["post-ending"]} />
						</span>
					) : null}
				</div>
			</div>
			<div className="grid gap-4 md:grid-cols-2">
				<section
					aria-label="Actions"
					className="space-y-3 rounded-xl bg-card p-4"
				>
					{post.isOwner ? (
						<OwnerActions post={post} />
					) : (
						<OfferAction
							post={post}
							state={stopped ? "stopped" : data.offerState}
						/>
					)}
					<ShareLink post={post} />
					<div className="flex flex-wrap items-center gap-2">
						{!post.isOwner && data.offerState !== "signed_out" ? (
							<ReportPost post={post} />
						) : null}
						{data.canModerate ? <StaffClose post={post} /> : null}
					</div>
				</section>
				{data.offers ? (
					<OffersReceived offers={data.offers} waiting={post.offerCount ?? 0} />
				) : null}
			</div>
			{similar.length > 0 ? (
				<section aria-labelledby="more-posts" className="space-y-3 pt-2">
					<h2 className="font-semibold" id="more-posts">
						More open posts from {post.user.name}
					</h2>
					<ul className="space-y-3">
						{similar.map((other) => (
							<li key={other.id}>
								<PostCard post={other} />
							</li>
						))}
					</ul>
				</section>
			) : null}
		</PageContainer>
	);
}
