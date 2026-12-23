"use client";

import { ITEMS_GONE_LABEL } from "@hype/contracts/trade-close";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { UserChip } from "@/components/core/user-chip";
import { RelativeTime } from "@/components/site/relative-time";
import { KindBadge } from "@/components/tf2/outpost/trade-kind";
import { countLabel } from "@/lib/format";

import { PostSideTotal } from "./post-price";
import { HasContents, PostSide, WantsContents } from "./post-sides";
import { hasTotal, wantsTotal } from "./post-total";
import {
	postHref,
	postOfferHref,
	type TradePost,
	type TradePostCloseReason,
} from "./types";

const CLOSE_REASON: Record<TradePostCloseReason, string> = {
	expired: "Expired after 14 days without a bump",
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

/**
 * The seam of the card: HAS, an arrow, WANTS. The arrow points right on wide
 * screens and down when the halves stack on a phone.
 */
function Seam() {
	return (
		<div
			aria-hidden="true"
			className="z-10 -my-3 flex shrink-0 items-center justify-center md:-mx-3 md:my-0"
		>
			<span className="flex size-9 items-center justify-center rounded-full bg-brand text-brand-foreground">
				<ArrowRightIcon className="hidden size-5 md:block" />
				<ArrowDownIcon className="size-5 md:hidden" />
			</span>
		</div>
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
		<div className="flex flex-col items-stretch md:flex-row">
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
 * One trade post as a wide row: what the poster HAS on the left, what they
 * WANT on the right, the notes under it, then who posted it and when it was
 * last bumped. `preview` renders the same card without links (new post form).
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
	const canOffer = post.status === "open" && post.allowOffers && !post.isOwner;
	return (
		<article
			aria-label={`Trade post by ${post.user.name}`}
			className="space-y-3 rounded-xl bg-card p-3 sm:p-4"
		>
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
			<footer className="flex flex-wrap items-center gap-x-3 gap-y-2 text-muted-foreground text-xs">
				<KindBadge kind="titan" />
				<UserChip className="text-foreground" user={post.user} />
				{preview ? (
					<span>Bumped just now</span>
				) : (
					<RelativeTime date={post.bumpedAt} prefix="Bumped" withTitle />
				)}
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
									className={buttonVariants({
										size: "sm",
										variant: "secondary",
									})}
									href={postHref(post)}
									prefetch={false}
								>
									View post
								</Link>
							</>
						)}
					</span>
				)}
			</footer>
		</article>
	);
}
