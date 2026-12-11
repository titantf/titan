"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { ArrowUpToLineIcon, PencilIcon, ShieldXIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CopyButton } from "@/components/core/copy-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";

import { useMarketAction } from "../use-market-action";
import type { TradePost, TradePostOfferState } from "./types";
import { postHref, postOfferHref } from "./types";

/**
 * Whole minutes until `iso`, refreshed every 15 s. Null until mounted, so the
 * server HTML and the first client render agree (the clock differs).
 */
function useMinutesUntil(iso: string): number | null {
	const [minutes, setMinutes] = useState<number | null>(null);
	useEffect(() => {
		const update = () =>
			setMinutes(
				Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000))
			);
		update();
		const timer = setInterval(update, 15_000);
		return () => clearInterval(timer);
	}, [iso]);
	return minutes;
}

/**
 * "Bump to the top", or the minutes until the next bump is allowed (one per
 * post every 60 minutes; the server decides, this only saves a failed click).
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
			disabled={wait !== 0 || bump.isPending}
			onClick={() => bump.mutate(undefined)}
			size="sm"
		>
			<ArrowUpToLineIcon data-icon="inline-start" />
			{wait ? `Bump again in ${wait} min` : "Bump to the top"}
		</Button>
	);
}

/** Bump, Edit and Close for the owner of an open post. */
export function OwnerActions({ post }: { post: TradePost }) {
	const close = useMarketAction(
		(_: undefined, attempt) =>
			api.post<TradePost>(`/api/market/posts/${post.id}/close`, undefined, {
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
				<ConfirmButton
					confirmLabel="Close post"
					description="The post leaves the board and nobody can make an offer from it any more. Your items, credits and gems are not affected. Offers you already received stay in your trade offers."
					disabled={close.isPending}
					onConfirm={() => close.mutate(undefined)}
					title="Close this trade post?"
					variant="secondary"
				>
					Close
				</ConfirmButton>
			</div>
			<p className="text-muted-foreground text-xs">
				One bump per post every 60 minutes. Bumps are free and cannot be bought.
				A post closes after 14 days without a bump.
			</p>
		</div>
	);
}

const OFFER_COPY: Record<
	Exclude<TradePostOfferState, "ok" | "self">,
	string
> = {
	closed: "This post is closed. Offers can no longer be made from it.",
	offers_off:
		"The poster does not take offers from this post. Ask them for their trade link to send an ordinary trade offer.",
	pending:
		"You have a pending offer on this post. Cancel it in your sent trade offers to send a different one.",
	signed_out: "Sign in to make an offer.",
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
					href="/trading?view=sent"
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
		<div className="bg-tint flex items-center gap-2 rounded-lg py-1 pr-1 pl-3">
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
			onConfirm={(reason) => close.mutate(reason)}
			title="Close this trade post as staff?"
			trigger={
				<Button disabled={close.isPending} size="sm" variant="destructive" />
			}
		>
			<ShieldXIcon data-icon="inline-start" />
			Close as staff
		</ReasonDialog>
	);
}
