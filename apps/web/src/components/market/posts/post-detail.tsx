"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { UserChip as PlayerChip } from "@/components/core/user-chip";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { countLabel, formatDate } from "@/lib/format";
import { UserChip } from "../item-tile";
import type { TradeStatus } from "../types";
import {
	OfferAction,
	OwnerActions,
	ReportPost,
	ShareLink,
	StaffClose,
} from "./post-actions";
import { PostCard, PostHalves, PostState } from "./post-card";
import type { TradePost, TradePostDetail, TradePostOffer } from "./types";
import { POSTS_KEY } from "./types";

const OFFER_STATUS: Record<TradeStatus, string> = {
	accepted: "Accepted",
	cancelled: "Cancelled by the sender",
	declined: "Declined",
	expired: "Expired",
	invalid: "No longer valid",
	pending: "Waiting for your answer",
};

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
							className={entry.gone ? "text-muted-foreground" : undefined}
							key={entry.inventoryItemId}
						>
							{entry.item
								? `${entry.item.quality} ${plainText(entry.item.name)}`
								: "Unknown item"}
							{entry.item?.type ? (
								<span className="text-muted-foreground">
									{" "}
									{entry.item.type}
								</span>
							) : null}
							{entry.gone ? " (no longer has this item)" : ""}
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
function OffersReceived({ offers }: { offers: TradePostOffer[] }) {
	const waiting = offers.filter((o) => o.status === "pending").length;
	return (
		<section
			aria-labelledby="post-offers"
			className="bg-card space-y-3 rounded-xl p-4"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="font-semibold" id="post-offers">
					Offers on this post
				</h2>
				<span className="text-muted-foreground text-sm tabular-nums">
					{offers.length === 0
						? "None yet"
						: `${countLabel(offers.length, "offer")}, ${waiting} waiting`}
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
							className="bg-tint flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm"
							key={offer.id}
						>
							<UserChip user={offer.sender} />
							<span
								className={
									offer.status === "pending"
										? "text-brand-text font-medium"
										: "text-muted-foreground"
								}
							>
								{OFFER_STATUS[offer.status]}
							</span>
							<RelativeTime
								className="text-muted-foreground text-xs"
								date={offer.createdAt}
							/>
							<Link
								className="ml-auto text-sm underline underline-offset-2"
								href={
									offer.status === "pending"
										? "/trading"
										: "/trading?view=history"
								}
							>
								{offer.status === "pending"
									? `Answer offer #${offer.ref}`
									: `Offer #${offer.ref} in history`}
							</Link>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function OpenChip() {
	return (
		<span className="bg-success/15 text-success inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium">
			Open
		</span>
	);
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
	return (
		<PageContainer className="space-y-4">
			<BackLink href="/market/posts">All trade posts</BackLink>
			<PageHeader
				badge={open ? <OpenChip /> : <PostState post={post} />}
				className="pb-0"
				description={
					open
						? "Open to offers. Nothing on this post is held: items and currency only move when the poster accepts a trade offer."
						: "This post is no longer on the board."
				}
				title="Trade post"
			/>
			{data.staffReason ? (
				<Alert>
					<AlertTitle>A moderator closed this post</AlertTitle>
					<AlertDescription>Reason: {data.staffReason}</AlertDescription>
				</Alert>
			) : null}
			<div className="bg-card space-y-4 rounded-xl p-3 sm:p-4">
				<PostHalves all post={post} size="lg" />
				<ItemNames post={post} />
				{post.notes ? (
					<p className="text-[15px] break-words whitespace-pre-line">
						{post.notes}
					</p>
				) : null}
				<div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
					<PlayerChip className="text-foreground" user={post.user} />
					<RelativeTime date={post.createdAt} prefix="Posted" withTitle />
					<RelativeTime date={post.bumpedAt} prefix="Bumped" withTitle />
					{open ? <span>Expires {formatDate(post.expiresAt)}</span> : null}
				</div>
			</div>
			<div className="grid gap-4 md:grid-cols-2">
				<section
					aria-label="Actions"
					className="bg-card space-y-3 rounded-xl p-4"
				>
					{post.isOwner ? (
						<OwnerActions post={post} />
					) : (
						<OfferAction post={post} state={data.offerState} />
					)}
					<ShareLink post={post} />
					<div className="flex flex-wrap items-center gap-2">
						{!post.isOwner && data.offerState !== "signed_out" ? (
							<ReportPost post={post} />
						) : null}
						{data.canModerate ? <StaffClose post={post} /> : null}
					</div>
				</section>
				{data.offers ? <OffersReceived offers={data.offers} /> : null}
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
