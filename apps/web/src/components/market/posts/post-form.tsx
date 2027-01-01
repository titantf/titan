"use client";

import { OUTPOST_MAX_OPEN_PLUS } from "@hype/contracts/outpost-limits";
import { TRADE_POST_NOTES_MAX } from "@hype/contracts/trade-post-limits";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useMemo, useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { SendError } from "@/components/core/send-error";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey, draftVersion } from "@/lib/form-draft";

import type { InventoryEntry, Items } from "../types";
import { MARKET_KEY, useMarketAction } from "../use-market-action";
import { usePostUsage } from "./auto-bump";
import { BOARD_HREF, MY_POSTS_HREF } from "./board-query";
import { HasItems } from "./has-items";
import { ListingsUsed } from "./listings-used";
import { PostAudience } from "./post-audience";
import { PostCard } from "./post-card";
import {
	draftErrors,
	draftToBody,
	draftToPreview,
	fullItems,
	newDraftName,
	type PostDraft,
	startDraft,
	withoutGone,
} from "./post-draft";
import {
	postHref,
	type TradePost,
	type TradePostBody,
	type TradePostUser,
} from "./types";
import { AmountField, WantsEditor } from "./wants-editor";

function Step({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-4 rounded-xl bg-card p-4">
			<h2 className="font-display font-extrabold text-lg uppercase leading-none">
				{title}
			</h2>
			{children}
		</section>
	);
}

/** Instead of the form, for a player with as many open posts as allowed. */
function PostLimit({ open, plus }: { open: number; plus: boolean }) {
	return (
		<Empty className="rounded-xl bg-card">
			<EmptyHeader>
				<EmptyTitle>You have {open} open trade posts</EmptyTitle>
				<EmptyDescription>
					{plus
						? "That is the most a player can have at once. Close one of them to post another."
						: `Close one of them to post another. With Titan+ you can have ${OUTPOST_MAX_OPEN_PLUS} at once.`}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Link
					className={buttonVariants({ size: "sm" })}
					href={MY_POSTS_HREF as Route}
				>
					My trade posts
				</Link>
			</EmptyContent>
		</Empty>
	);
}

/** The player as the preview card shows them. */
function posterFrom(
	me: ReturnType<typeof useMe>["data"]
): TradePostUser | null {
	if (!me) {
		return null;
	}
	const { profile, user } = me;
	return {
		avatar: profile?.avatar ?? user.image ?? "",
		flair: null,
		legacyId: profile?.legacyId ?? null,
		level: me.level,
		name: profile?.name ?? user.name,
		nameColor: profile?.nameColor ?? "",
		rebirths: me.rebirths,
		steamId: user.steamId ?? "",
		userId: user.id,
		username: profile?.username ?? null,
	};
}

/**
 * New trade post, or the edit of an open one (`initialPost`). Four steps and
 * a live preview of the card exactly as the board will show it. Posting
 * holds nothing: the copy says so before the button. In a dialog, `onCancel`
 * and `onPosted` close it instead of going to another page.
 */
export function PostForm({
	forGuild = false,
	initialPost,
	onCancel,
	onPosted,
	startItem,
}: {
	/** A new post that starts as one for the player's guild alone (#6340). */
	forGuild?: boolean;
	initialPost?: TradePost;
	onCancel?: () => void;
	onPosted?: () => void;
	/** The item a new post starts with (#4585). */
	startItem?: string;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const id = useId();
	const ids = {
		audience: `${id}-audience`,
		hasCredits: `${id}-has-credits`,
		hasGems: `${id}-has-gems`,
		hasSearch: `${id}-has-search`,
		notes: `${id}-notes`,
		offers: `${id}-allow-offers`,
		share: `${id}-share-to-feed`,
		wantCredits: `${id}-want-credits`,
		wantGems: `${id}-want-gems`,
		wantOffers: `${id}-want-offers`,
		wantSearch: `${id}-want-search`,
	};
	const [start] = useState(() => startDraft(initialPost, startItem, forGuild));
	const about = initialPost
		? `${initialPost.id}:${draftVersion(start)}`
		: newDraftName(startItem, forGuild);
	const [typed, setDraft, clearDraft] = useSessionDraft(
		draftKey("trade-post", me?.user.id, about),
		start
	);
	const form = useFormErrors();
	const patch = (next: Partial<PostDraft>) =>
		setDraft((current) => ({ ...current, ...next }));

	const inventory = useQuery({
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	const usage = usePostUsage();
	const byId = useMemo(
		() =>
			new Map((inventory.data?.items ?? []).map((e) => [e.inventoryItemId, e])),
		[inventory.data]
	);
	// A kept draft, or a post being edited, can name items that were traded
	// away since: the picker cannot show them, so nobody could take them out.
	const draft = useMemo<PostDraft>(
		() => (inventory.data ? withoutGone(typed, byId, initialPost) : typed),
		[byId, initialPost, inventory.data, typed]
	);
	const blocked = useMemo(
		() => fullItems(usage.data, initialPost),
		[usage.data, initialPost]
	);

	const attempt = useKeptAttempt(
		draftKey("trade-post-sent", me?.user.id, about)
	);
	const save = useMarketAction(
		(body: TradePostBody) =>
			attempt.send(body, (init) =>
				initialPost
					? api.patch<TradePost>(
							`/api/market/posts/${initialPost.id}`,
							body,
							init
						)
					: api.post<TradePost>("/api/market/posts", body, init)
			),
		{
			onSuccess: (post) => {
				clearDraft();
				if (onPosted) {
					onPosted();
				} else {
					router.push(postHref(post));
				}
			},
			success: () =>
				initialPost ? "Changes saved." : "Posted. Your post is on the board.",
		}
	);

	const user = initialPost?.user ?? posterFrom(me);

	const openPosts = usage.data?.openPosts ?? 0;
	if (!initialPost && usage.data && openPosts >= usage.data.maxOpenPosts) {
		return <PostLimit open={openPosts} plus={usage.data.plus} />;
	}

	const balances = me?.balances ?? null;
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(draftToBody(draft)),
				() => {
					const errors = draftErrors(draft, balances);
					return {
						[ids.hasCredits]: errors.hasCredits,
						[ids.hasGems]: errors.hasGems,
						[ids.hasSearch]: errors.has,
						[ids.notes]: errors.notes,
						[ids.wantCredits]: errors.wantCredits,
						[ids.wantGems]: errors.wantGems,
						[ids.wantSearch]: errors.wants,
					};
				}
			)}
		>
			<Step title="1. What you have">
				<HasItems
					blocked={blocked}
					error={form.error(ids.hasSearch)}
					fieldId={ids.hasSearch}
					invalid={form.invalid(ids.hasSearch)}
					inventory={inventory}
					onChange={(hasItems) => {
						patch({ hasItems });
						form.clear(ids.hasSearch);
					}}
					selected={draft.hasItems}
				/>
				<div className="flex flex-wrap gap-4">
					<AmountField
						error={form.error(ids.hasCredits)}
						hint={
							balances ? (
								<>
									Optional. You have{" "}
									<CurrencyAmount
										amount={balances.credits}
										currency="credits"
									/>
									.
								</>
							) : (
								"Optional."
							)
						}
						id={ids.hasCredits}
						invalid={form.invalid(ids.hasCredits)}
						label="Credits you have ($)"
						onChange={(hasCredits) => {
							patch({ hasCredits });
							form.clear(ids.hasCredits);
							form.clear(ids.hasSearch);
						}}
						value={draft.hasCredits}
					/>
					<AmountField
						error={form.error(ids.hasGems)}
						gems
						hint={
							balances ? (
								<>
									Optional. You have{" "}
									<CurrencyAmount amount={balances.gems} currency="gems" />.
								</>
							) : (
								"Optional."
							)
						}
						id={ids.hasGems}
						invalid={form.invalid(ids.hasGems)}
						label="Gems you have"
						onChange={(hasGems) => {
							patch({ hasGems });
							form.clear(ids.hasGems);
							form.clear(ids.hasSearch);
						}}
						value={draft.hasGems}
					/>
				</div>
			</Step>

			<Step title="2. What you want">
				<WantsEditor
					draft={draft}
					errors={{
						credits: form.error(ids.wantCredits),
						gems: form.error(ids.wantGems),
						wants: form.error(ids.wantSearch),
					}}
					fieldIds={{
						credits: ids.wantCredits,
						gems: ids.wantGems,
						offers: ids.wantOffers,
					}}
					invalid={form.invalid}
					onChange={(next) => {
						patch(next);
						form.clear(ids.wantSearch);
						form.clear(ids.wantCredits);
						form.clear(ids.wantGems);
					}}
					searchId={ids.wantSearch}
				/>
			</Step>

			<Step title="3. Notes and offers">
				<PostAudience
					editing={Boolean(initialPost)}
					guildOnly={draft.guildOnly}
					id={ids.audience}
					onChange={(guildOnly) => patch({ guildOnly })}
				/>
				<div className="space-y-1.5">
					<div className="flex items-baseline justify-between gap-2">
						<Label htmlFor={ids.notes}>Notes</Label>
						<span className="text-muted-foreground text-xs tabular-nums">
							{draft.notes.length} of {TRADE_POST_NOTES_MAX}
						</span>
					</div>
					<Textarea
						id={ids.notes}
						maxLength={TRADE_POST_NOTES_MAX}
						onChange={(e) => {
							patch({ notes: e.target.value });
							form.clear(ids.notes);
						}}
						placeholder="Anything a trader should know. Optional."
						rows={3}
						value={draft.notes}
						{...form.invalid(ids.notes)}
					/>
					{form.error(ids.notes)}
					<p className="text-muted-foreground text-xs">
						Plain text. No links to other sites and no real-money trades: such
						posts are closed by moderators.
					</p>
				</div>
				<div className="flex items-start gap-3 rounded-lg bg-tint p-3">
					<Switch
						checked={draft.allowOffers}
						id={ids.offers}
						onCheckedChange={(allowOffers) => patch({ allowOffers })}
					/>
					<div className="space-y-0.5">
						<Label htmlFor={ids.offers}>Allow offers from this post</Label>
						<p className="text-muted-foreground text-xs">
							{draft.guildOnly ? "Members of your guild" : "Anyone signed in"}{" "}
							can send you a trade offer for the items on this post, without
							your trade link. They cannot see or ask for the rest of your
							inventory, and nothing moves unless you accept. It stops when the
							post closes. Off: the post is only an advert.
						</p>
					</div>
				</div>
				{initialPost || draft.guildOnly ? null : (
					<div className="flex items-start gap-3 rounded-lg bg-tint p-3">
						<Switch
							checked={draft.shareToFeed}
							id={ids.share}
							onCheckedChange={(shareToFeed) => patch({ shareToFeed })}
						/>
						<div className="space-y-0.5">
							<Label htmlFor={ids.share}>Share in the activity feed</Label>
							<p className="text-muted-foreground text-xs">
								Your trade shows in the feed with what you have and want. Off:
								it is only on the board.
							</p>
						</div>
					</div>
				)}
			</Step>

			<Step title="4. Preview">
				{user ? (
					<div className="rounded-xl bg-tint p-2">
						<PostCard post={draftToPreview(draft, byId, user)} preview />
					</div>
				) : null}
				<p className="text-sm">
					Posting does not hold or move anything. Your items, credits and gems
					stay with you until you accept a trade offer. The post stays up for 14
					days after its last bump.
				</p>
				{form.summary()}
				<SendError error={save.error} />
				<div className="flex flex-wrap items-center gap-2">
					{/* Also once it is posted, until the next page shows. */}
					<Button busy={save.isPending || save.isSuccess} type="submit">
						{initialPost ? "Save changes" : "Post"}
					</Button>
					{onCancel ? (
						<Button
							onClick={() => {
								clearDraft();
								onCancel();
							}}
							type="button"
							variant="ghost"
						>
							Cancel
						</Button>
					) : (
						<Link
							className={buttonVariants({ variant: "ghost" })}
							href={
								(initialPost
									? (postHref(initialPost) as string)
									: BOARD_HREF) as Route
							}
							onClick={clearDraft}
						>
							Cancel
						</Link>
					)}
					{!initialPost && usage.data ? (
						<ListingsUsed
							max={usage.data.maxOpenPosts}
							open={openPosts}
							plus={usage.data.plus}
						/>
					) : null}
				</div>
			</Step>
		</form>
	);
}
