"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Ref, useImperativeHandle, useState } from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCompact, formatNumberFull } from "@/lib/format";

import { ROW_BUTTON, ROW_ICON, ROW_TEXT } from "./action-row";
import { errorToast, rewardToast } from "./feedback";
import { countAfter, type Likes, saveLike, showLike } from "./like-cache";
import { LikeHeart } from "./like-heart";
import { HOLD_LOOK, type HoldProps } from "./reactions/use-press-hold";
import type { DailyReward } from "./types";
import { readCountsAgain } from "./use-live-counts";

/** A small count shows nothing at zero. */
export const compactOrNothing = (n: number) => (n > 0 ? formatCompact(n) : "");
export const fullOrNothing = (n: number) => (n > 0 ? formatNumberFull(n) : "");

/** Likes from outside the button: a double tap on the post, and the tray. */
export interface LikeControl {
	/** Likes it, unless it is liked already (a double tap never unlikes). */
	like: () => void;
	/** As the button shows it now. */
	liked: boolean;
	/** What a tap on the button does. */
	toggle: () => void;
}

/** "12,345 likes": the exact count, for labels and titles. */
const likesText = (n: number) =>
	`${formatNumberFull(n)} ${n === 1 ? "like" : "likes"}`;

/**
 * An action row's like (#800, #1415): a round 22px heart that toggles, then
 * the count, on a post a button of its own that opens the Likes list. The
 * count is always mounted (hidden at zero), so the first like's count rolls in
 * too. Its touch area grows up and down only: to the side it would lie on the
 * heart, and a like would open the list.
 */
export function RowLike({
	liked,
	count,
	disabled,
	hold,
	onToggle,
	onCountClick,
}: {
	liked: boolean;
	count: number;
	disabled?: boolean;
	/** Press and hold on the heart, for the reactions (#6345). */
	hold?: HoldProps;
	onToggle: () => void;
	onCountClick?: () => void;
}) {
	return (
		<>
			<Button
				aria-label={liked ? "Unlike" : "Like"}
				aria-pressed={liked}
				className={cn(ROW_BUTTON, hold && HOLD_LOOK)}
				data-tap=""
				disabled={disabled}
				onClick={onToggle}
				size="icon-lg"
				title={liked ? "Unlike" : "Like"}
				variant="ghost"
				{...hold}
			>
				<LikeHeart className={ROW_ICON} liked={liked} />
				{/* The quiet look writes the action as a word (site-looks.css). */}
				<span data-quiet-word="">{liked ? "liked" : "like"}</span>
			</Button>
			<button
				aria-label={
					onCountClick
						? `${likesText(count)}. Show who liked this`
						: likesText(count)
				}
				className={cn(
					"-ml-1 h-9 min-w-[24px] rounded-md pr-1 pl-0.5 text-left tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring disabled:no-underline pointer-coarse:after:w-full",
					ROW_TEXT
				)}
				data-like-count=""
				data-tap=""
				disabled={!onCountClick}
				hidden={count === 0}
				onClick={onCountClick}
				title={likesText(count)}
				type="button"
			>
				<RollingNumber
					format={compactOrNothing}
					full={fullOrNothing}
					value={count}
				/>
			</button>
		</>
	);
}

function sameLikes(a: Likes, b: Likes): boolean {
	return a.count === b.count && a.liked === b.liked;
}

/**
 * The list was read again and the server says something else now (liked on the
 * post's own page, in another window, or by someone else). Only what changed is
 * taken over: a live count says nothing about the viewer's own like.
 */
function afterServer(shown: Likes, before: Likes, said: Likes): Likes {
	return {
		count: before.count === said.count ? shown.count : said.count,
		liked: before.liked === said.liked ? shown.liked : said.liked,
	};
}

/**
 * Optimistic like toggle backed by an idempotent PUT { liked }. Every cached
 * list that shows the same post or comment follows it, also when the player has
 * left the page before the answer (like-cache.ts).
 */
export function LikeButton({
	endpoint,
	id,
	asPostAuthor,
	initialLiked,
	initialCount,
	disabled,
	size = "sm",
	onLikedChange,
	onCountClick,
	control,
	hold,
}: {
	control?: Ref<LikeControl>;
	/** e.g. /api/social/posts/<id>/like */
	endpoint: string;
	/** The post or comment that is liked. */
	id: string;
	/** The viewer wrote the post this comment is under. */
	asPostAuthor?: boolean;
	initialLiked: boolean;
	initialCount: number;
	disabled?: boolean;
	/** "row" only: press and hold on the heart (#6345). */
	hold?: HoldProps;
	/** "row": an action row's round heart with its count beside it (#800). */
	size?: "sm" | "lg" | "row";
	/** Told at once (and again if the save fails) whether it is liked now. */
	onLikedChange?: (liked: boolean) => void;
	/** "row" only: the count opens the Likes list. */
	onCountClick?: () => void;
}) {
	const [state, setState] = useState<Likes>({
		count: initialCount,
		liked: initialLiked,
	});
	const [sent, setSent] = useState(state);
	const client = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const of = { asPostAuthor, id };
	const mutation = useMutation({
		mutationFn: (liked: boolean) =>
			api.put<{
				likeCount?: number;
				liked: boolean;
				/** The forum's name for the count. */
				likes?: number;
				reward?: DailyReward | null;
			}>(endpoint, { liked }),
		onError: (error, _liked, previous) => {
			if (previous) {
				const before = previous as Likes;
				setState(before);
				onLikedChange?.(before.liked);
				showLike(client, of, before);
				readCountsAgain(client, [id]);
			}
			errorToast(error);
		},
		onMutate: (liked) => {
			const previous = state;
			const next = { count: countAfter(state.count, liked), liked };
			setState(next);
			onLikedChange?.(liked);
			showLike(client, of, next);
			return previous;
		},
		onSuccess: (data) => {
			const count = data.likeCount ?? data.likes ?? state.count;
			const saved = { count, liked: data.liked };
			setState(saved);
			saveLike(client, of, saved);
			if (data.reward) {
				rewardToast(data.reward);
				invalidateMe();
			}
		},
	});
	const said = { count: initialCount, liked: initialLiked };
	if (!(mutation.isPending || sameLikes(sent, said))) {
		setSent(said);
		setState(afterServer(state, sent, said));
	}
	const toggle = () => {
		// Not disabled while saving, so the heart's pop isn't dimmed.
		if (!(disabled || mutation.isPending)) {
			mutation.mutate(!state.liked);
		}
	};
	useImperativeHandle(control, () => ({
		like: () => {
			if (!state.liked) {
				toggle();
			}
		},
		liked: state.liked,
		toggle,
	}));
	if (size === "row") {
		return (
			<RowLike
				count={state.count}
				disabled={disabled}
				hold={hold}
				liked={state.liked}
				onCountClick={onCountClick}
				onToggle={toggle}
			/>
		);
	}
	const lg = size === "lg";
	// The name carries the count the button shows, as the comments toggle's
	// does: a label without it hides the number from screen readers.
	// The large one always reads "Like", so its name does too: that it is on is
	// said by `aria-pressed`.
	const verb = state.liked && !lg ? "Unlike" : "Like";
	const exact = (lg ? formatNumberFull : fullOrNothing)(state.count);
	const label = exact
		? `${verb}, ${exact} ${state.count === 1 ? "like" : "likes"}`
		: verb;
	return (
		<Button
			aria-label={label}
			aria-pressed={state.liked}
			// The pill keeps its surface on hover; the heart is the feedback.
			className={cn(
				lg &&
					"like-pill bg-(--like-pill-bg) hover:bg-(--like-pill-bg) dark:hover:bg-(--like-pill-bg)"
			)}
			data-tap=""
			disabled={disabled}
			onClick={toggle}
			size={lg ? "lg" : "xs"}
			variant="ghost"
		>
			<LikeHeart liked={state.liked} />
			{lg ? (
				<span>Like</span>
			) : (
				// The quiet look writes the action as a word (site-looks.css).
				<span data-quiet-word="">{state.liked ? "liked" : "like"}</span>
			)}{" "}
			{/* Always mounted, so the first like's count rolls in too. */}
			<RollingNumber
				className={cn(lg && "text-muted-foreground")}
				format={lg ? formatCompact : compactOrNothing}
				full={lg ? formatNumberFull : fullOrNothing}
				value={state.count}
			/>
		</Button>
	);
}
