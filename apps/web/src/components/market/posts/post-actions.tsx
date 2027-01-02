"use client";

import { OUTPOST_BUMP_MINUTES } from "@hype/contracts/outpost-limits";
import type { CloseAnswer } from "@hype/contracts/trade-close";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	ArrowUpToLineIcon,
	GlobeIcon,
	PencilIcon,
	ShieldXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { CopyButton } from "@/components/core/copy-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";

import { useMarketAction } from "../use-market-action";
import { PostAutoBump, useMinutesUntil } from "./auto-bump";
import { SoldDialog } from "./sold-dialog";
import {
	postHref,
	postOfferHref,
	type TradePost,
	type TradePostOfferState,
} from "./types";

/**
 * "Bump to the top", or the minutes until the next bump is allowed (one per
 * post every 30 minutes; the server decides, this only saves a failed click).
 */
export function BumpButton({ post }: { post: TradePost }) {
	const wait = useMinutesUntil(post.nextBumpAt);
	const bump = useMarketAction(
		(_: undefined, attempt) =>
			api.post<TradePost>(`/api/market/posts/${post.id}/bump`, undefined, {
				idempotencyKey: attempt.idempotencyKey,
			}),
		{ success: () => "Bumped. Your post is on top of the board." }
	);
	return (
		<Button
			busy={bump.isPending}
			disabled={wait !== 0}
			onClick={() => bump.mutate(undefined)}
			size="sm"
		>
			<ArrowUpToLineIcon data-icon="inline-start" />
			{wait ? `Bump again in ${wait} min` : "Bump to the top"}
		</Button>
	);
}

/** Shows a guild-only post to everyone from now on (#6340). */
function OpenToEveryone({ post }: { post: TradePost }) {
	const open = useMarketAction(
		(_: undefined, attempt) =>
			api.post<TradePost>(`/api/market/posts/${post.id}/open`, undefined, {
				idempotencyKey: attempt.idempotencyKey,
			}),
		{ success: () => "Everyone can see your post now." }
	);
	return (
		<div className="space-y-2 rounded-lg bg-tint p-3">
			<p className="text-muted-foreground text-xs">
				Only members of your guild see this post and can make an offer. When you
				open it to everyone, it stays that way.
			</p>
			<Button
				busy={open.isPending}
				onClick={() => open.mutate(undefined)}
				size="sm"
				variant="secondary"
			>
				<GlobeIcon data-icon="inline-start" />
				Open to everyone
			</Button>
		</div>
	);
}

/** Bump, Edit and Close for the owner of an open post. */
export function OwnerActions({ post }: { post: TradePost }) {
	const [closing, setClosing] = useState(false);
	const close = useMarketAction(
		(answer: CloseAnswer, attempt) =>
			api.post<TradePost>(`/api/market/posts/${post.id}/close`, answer, {
				idempotencyKey: attempt.idempotencyKey,
			}),
		{ success: () => "Post closed." }
	);
	if (post.status !== "open") {
		return null;
	}
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-center gap-2">
				<BumpButton post={post} />
				<Link
					className={buttonVariants({ size: "sm", variant: "secondary" })}
					href={`/market/posts/${post.id}/edit` as Route}
				>
					<PencilIcon data-icon="inline-start" />
					Edit
				</Link>
				<Button
					busy={close.isPending}
					onClick={() => setClosing(true)}
					size="sm"
					variant="secondary"
				>
					Close
				</Button>
				<SoldDialog
					description="The post leaves the board and nobody can make an offer from it any more. Your items, credits and gems are not affected. Offers you already received stay in your trade offers."
					onAnswer={(answer) => close.mutateAsync(answer)}
					onOpenChange={setClosing}
					open={closing}
					title="Close this trade post?"
				/>
			</div>
			{post.guildOnly ? <OpenToEveryone post={post} /> : null}
			<PostAutoBump post={post} />
			<p className="text-muted-foreground text-xs">
				One bump per post every {OUTPOST_BUMP_MINUTES} minutes, free for
				everyone. A post closes after 14 days without a bump.
			</p>
		</div>
	);
}

const OFFER_COPY: Record<
	Exclude<TradePostOfferState, "ok" | "self">,
	string
> = {
	blocked: "One of you blocked the other, so you can't trade with this player.",
	closed: "This post is closed. Offers can no longer be made from it.",
	guild: "Only members of the poster's guild can make an offer.",
	offers_off:
		"The poster does not take offers from this post. Ask them for their trade link to send an ordinary trade offer.",
	pending:
		"You have a pending offer on this post. Cancel it in your sent trade offers to send a different one.",
	signed_out: "Sign in to make an offer.",
	stopped: "This post's items can't be traded any more.",
};

/** "Make an offer", or why it cannot be made, for everyone but the owner. */
export function OfferAction({
	post,
	state,
}: {
	post: TradePost;
	state: TradePostOfferState;
}) {
	if (state === "self") {
		return null;
	}
	if (state === "ok") {
		return (
			<div className="space-y-2">
				<Link className={buttonVariants()} href={postOfferHref(post)}>
					Make an offer
				</Link>
				<p className="text-muted-foreground text-xs">
					Opens the trade offer builder with {post.user.name} and the items of
					this post. Nothing is held or moved until they accept your offer.
				</p>
			</div>
		);
	}
	return (
		<div className="space-y-2">
			<p className="text-sm">{OFFER_COPY[state]}</p>
			{state === "signed_out" ? (
				<Link
					className={buttonVariants({ size: "sm" })}
					href={
						`/login?callbackURL=${encodeURIComponent(postHref(post))}` as Route
					}
				>
					Sign in with Steam
				</Link>
			) : null}
			{state === "pending" ? (
				<Link
					className={buttonVariants({ size: "sm", variant: "secondary" })}
					href="/trading/sent"
				>
					My sent offers
				</Link>
			) : null}
		</div>
	);
}

/** Copy the short address of the post. */
export function ShareLink({ post }: { post: TradePost }) {
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);
	const path = postHref(post);
	return (
		<div className="flex items-center gap-2 rounded-lg bg-tint py-1 pr-1 pl-3">
			<span className="min-w-0 flex-1 truncate text-sm">
				<span className="text-muted-foreground">Share link </span>
				{path}
			</span>
			<CopyButton
				label="Copy the link to this post"
				value={`${origin}${path}`}
			/>
		</div>
	);
}

/** Report (signed-in players, not the owner). */
export function ReportPost({ post }: { post: TradePost }) {
	return <ReportContentDialog targetId={post.id} type="trade_post" />;
}

/** Staff: close a post with a reason. The poster is notified with the reason. */
export function StaffClose({ post }: { post: TradePost }) {
	const close = useMarketAction(
		(reason: string, attempt) =>
			api.post<TradePost>(
				`/api/market/posts/admin/${post.id}/close`,
				{ reason },
				{ idempotencyKey: attempt.idempotencyKey }
			),
		{ success: () => "Post closed. The poster was notified." }
	);
	return (
		<ReasonDialog
			confirmLabel="Close post"
			description={`Closes ${post.user.name}'s post and hides it from the board. They are told the reason. Their items are not affected. The action is written to the staff log.`}
			destructive
			onConfirm={(reason) => close.mutateAsync(reason)}
			title="Close this trade post as staff?"
			trigger={
				<Button busy={close.isPending} size="sm" variant="destructive" />
			}
		>
			<ShieldXIcon data-icon="inline-start" />
			Close as staff
		</ReasonDialog>
	);
}
