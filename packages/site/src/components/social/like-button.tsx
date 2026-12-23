"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { type Ref, useImperativeHandle, useState } from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCompact, formatNumberFull } from "@/lib/format";

import { ROW_BUTTON, ROW_ICON, ROW_TEXT } from "./action-row";
import { errorToast, rewardToast } from "./feedback";
import { LikeHeart } from "./like-heart";
import type { DailyReward } from "./types";

/** A small count shows nothing at zero. */
export const compactOrNothing = (n: number) => (n > 0 ? formatCompact(n) : "");
export const fullOrNothing = (n: number) => (n > 0 ? formatNumberFull(n) : "");

/** Likes from outside the button (a double tap on the post). */
export interface LikeControl {
	/** Likes it, unless it is liked already (a double tap never unlikes). */
	like: () => void;
}

/** "12,345 likes": the exact count, for labels and titles. */
const likesText = (n: number) =>
	`${formatNumberFull(n)} ${n === 1 ? "like" : "likes"}`;

/**
 * An action row's like (#800, #1415): a round 22px heart that toggles, then
 * the count, on a post a button of its own that opens the Likes list. The
 * count is always mounted (hidden at zero), so the first like's count rolls in
 * too.
 */
export function RowLike({
	liked,
	count,
	disabled,
	onToggle,
	onCountClick,
}: {
	liked: boolean;
	count: number;
	disabled?: boolean;
	onToggle: () => void;
	onCountClick?: () => void;
}) {
	return (
		<>
			<Button
				aria-label={liked ? "Unlike" : "Like"}
				aria-pressed={liked}
				className={ROW_BUTTON}
				data-tap=""
				disabled={disabled}
				onClick={onToggle}
				size="icon-lg"
				title={liked ? "Unlike" : "Like"}
				variant="ghost"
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
					"-ml-1.5 h-9 rounded-md px-1 tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring disabled:no-underline",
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

interface Likes {
	count: number;
	liked: boolean;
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

/** Optimistic like toggle backed by an idempotent PUT { liked }. */
export function LikeButton({
	endpoint,
	initialLiked,
	initialCount,
	disabled,
	size = "sm",
	onLikedChange,
	onSaved,
	onCountClick,
	control,
}: {
	control?: Ref<LikeControl>;
	/** e.g. /api/social/posts/<id>/like */
	endpoint: string;
	initialLiked: boolean;
	initialCount: number;
	disabled?: boolean;
	/** "row": an action row's round heart with its count beside it (#800). */
	size?: "sm" | "lg" | "row";
	/** Told at once (and again if the save fails) whether it is liked now. */
	onLikedChange?: (liked: boolean) => void;
	/** The like is saved; `count` is the server's, this like included. */
	onSaved?: (count: number) => void;
	/** "row" only: the count opens the Likes list. */
	onCountClick?: () => void;
}) {
	const [state, setState] = useState({
		count: initialCount,
		liked: initialLiked,
	});
	const [sent, setSent] = useState(state);
	const invalidateMe = useInvalidateMe();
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
				setState(previous as typeof state);
				onLikedChange?.((previous as typeof state).liked);
			}
			errorToast(error);
		},
		onMutate: (liked) => {
			const previous = state;
			setState({ count: Math.max(0, state.count + (liked ? 1 : -1)), liked });
			onLikedChange?.(liked);
			return previous;
		},
		onSuccess: (data) => {
			const count = data.likeCount ?? data.likes ?? state.count;
			setState({ count, liked: data.liked });
			onSaved?.(count);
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
	useImperativeHandle(
		control,
		() => ({
			like: () => {
				if (!(state.liked || disabled || mutation.isPending)) {
					mutation.mutate(true);
				}
			},
		}),
		[state.liked, disabled, mutation]
	);
	const toggle = () => {
		// Not disabled while saving, so the heart's pop isn't dimmed.
		if (!mutation.isPending) {
			mutation.mutate(!state.liked);
		}
	};
	if (size === "row") {
		return (
			<RowLike
				count={state.count}
				disabled={disabled}
				liked={state.liked}
				onCountClick={onCountClick}
				onToggle={toggle}
			/>
		);
	}
	const lg = size === "lg";
	// The name carries the count the button shows, as the comments toggle's
	// does: a label without it hides the number from screen readers.
	const verb = state.liked ? "Unlike" : "Like";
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
			)}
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
