"use client";

import { ITEMS_GONE_LABEL } from "@hype/contracts/trade-close";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

import { UserChip } from "@/components/core/user-chip";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { RelativeTime } from "@/components/site/relative-time";
import { TodoMark } from "@/components/site/section-count";
import { KindBadge } from "@/components/tf2/outpost/trade-kind";
import { TradeScore } from "@/components/trade-reputation/trade-score";
import { countLabel } from "@/lib/format";

import { PostSideTotal } from "./post-price";
import { HasContents, WantsContents } from "./post-sides";
import { allStopped, hasTotal, wantsTotal } from "./post-total";
import { PostSide, Seam, TRADE_BAR, TRADE_HALVES } from "./trade-halves";
import {
	postHref,
	postOfferHref,
	type TradePost,
	type TradePostCloseReason,
} from "./types";

const CLOSE_REASON: Record<TradePostCloseReason, string> = {
	expired: "Expired after 14 days without a bump",
	guild: "Closed, the poster is not in the guild any more",
	items_gone: ITEMS_GONE_LABEL,
	owner: "Closed by the poster",
	staff: "Closed by a moderator",
};

/** "Traded", "Expired…" for a post that is no longer open; nothing while it is. */
export function PostState({ post }: { post: TradePost }) {
	if (post.status === "open") {
		return null;
	}
	const traded = post.status === "traded";
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center rounded-full px-2.5 font-medium text-xs",
				traded
					? "bg-success/15 text-success"
					: "bg-tint-strong text-muted-foreground"
			)}
		>
			{traded ? "Traded" : CLOSE_REASON[post.closedReason ?? "owner"]}
		</span>
	);
}

/** The two halves of a post, on their own (the form's preview uses it too). */
export function PostHalves({
	post,
	all = false,
	size,
	emptyHas,
	emptyWants,
}: {
	post: Pick<TradePost, "has" | "wants">;
	all?: boolean;
	size?: "md" | "lg";
	emptyHas?: string;
	emptyWants?: string;
}) {
	const hasNothing =
		post.has.items.length === 0 &&
		post.has.credits === 0 &&
		post.has.gems === 0;
	return (
		<div className={TRADE_HALVES}>
			<PostSide
				empty={hasNothing ? emptyHas : undefined}
				label="Has"
				tone="has"
				total={<PostSideTotal total={hasTotal(post.has)} />}
			>
				<HasContents all={all} has={post.has} size={size} />
			</PostSide>
			<Seam />
			<PostSide
				empty={post.wants.length === 0 ? emptyWants : undefined}
				label="Wants"
				tone="wants"
				total={<PostSideTotal total={wantsTotal(post.wants)} />}
			>
				<WantsContents all={all} size={size} wants={post.wants} />
			</PostSide>
		</div>
	);
}

/**
 * One trade post as a wide row: who posted it and when it was last bumped on a
 * bar, then what the poster HAS on the left and what they WANT on the right,
 * and the notes under it. `preview` renders the same card without links (new post form).
 */
export function PostCard({
	post,
	preview = false,
	actions,
}: {
	post: TradePost;
	preview?: boolean;
	/** Replaces the default "Make an offer" / "View post" links. */
	actions?: ReactNode;
}) {
	const canOffer =
		post.status === "open" &&
		post.allowOffers &&
		!post.isOwner &&
		!allStopped(post.has);
	return (
		<article
			aria-label={`Trade post by ${post.user.name}`}
			className="rounded-xl bg-card"
		>
			<header className={cn(TRADE_BAR, "text-muted-foreground text-xs")}>
				<KindBadge kind="titan" />
				<UserChip className="text-foreground" user={post.user} />
				{post.guildOnly ? <GuildOnlyMark /> : null}
				{preview ? null : <TradeScore steamId={post.user.steamId} />}
				{preview ? (
					<span>Bumped just now</span>
				) : (
					<RelativeTime date={post.bumpedAt} prefix="Bumped" withTitle />
				)}
				{post.isOwner && post.status === "open" && !preview ? (
					<span className="inline-flex items-center gap-1.5">
						<RelativeTime date={post.expiresAt} prefix="Ends" withTitle />
						<TodoMark id={post.id} kinds={["post-ending"]} />
					</span>
				) : null}
				<PostState post={post} />
				{post.isOwner && post.offerCount ? (
					<span className="inline-flex h-6 items-center rounded-full bg-brand/15 px-2.5 font-medium text-brand-text tabular-nums">
						{countLabel(post.offerCount, "offer")} waiting
					</span>
				) : null}
				{preview ? null : (
					<span className="ml-auto flex flex-wrap items-center gap-2">
						{actions ?? (
							<>
								{canOffer ? (
									<Link
										aria-label={`Make an offer on the trade post by ${post.user.name}`}
										className={buttonVariants({ size: "sm" })}
										href={postOfferHref(post)}
										prefetch={false}
									>
										Make an offer
									</Link>
								) : null}
								<Link
									aria-label={`View the trade post by ${post.user.name}`}
									className={cn(
										buttonVariants({ size: "sm", variant: "outline" }),
										"text-foreground"
									)}
									href={postHref(post)}
									prefetch={false}
								>
									View post
								</Link>
							</>
						)}
					</span>
				)}
			</header>
			<div className="space-y-3 p-3 sm:p-4">
				<PostHalves
					emptyHas={preview ? "Nothing picked yet." : undefined}
					emptyWants={preview ? "Nothing wanted yet." : undefined}
					post={post}
				/>
				{post.notes ? (
					<p className="line-clamp-3 whitespace-pre-line break-words text-sm">
						{post.notes}
					</p>
				) : null}
			</div>
		</article>
	);
}
