"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { type Ref, useImperativeHandle, useState } from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCompact, formatNumberFull } from "@/lib/format";

import { errorToast, rewardToast } from "./feedback";
import { LikeHeart } from "./like-heart";
import type { DailyReward } from "./types";

/** A small like shows no count at zero. */
const compactOrNothing = (n: number) => (n > 0 ? formatCompact(n) : "");
const fullOrNothing = (n: number) => (n > 0 ? formatNumberFull(n) : "");

/** Likes from outside the button (a double tap on the post). */
export interface LikeControl {
	/** Likes it, unless it is liked already (a double tap never unlikes). */
	like: () => void;
}

/** Optimistic like toggle backed by an idempotent PUT { liked }. */
export function LikeButton({
	endpoint,
	initialLiked,
	initialCount,
	disabled,
	size = "sm",
	onLikedChange,
	control,
}: {
	control?: Ref<LikeControl>;
	/** e.g. /api/social/posts/<id>/like */
	endpoint: string;
	initialLiked: boolean;
	initialCount: number;
	disabled?: boolean;
	size?: "sm" | "lg";
	/** Told at once (and again if the save fails) whether it is liked now. */
	onLikedChange?: (liked: boolean) => void;
}) {
	const [state, setState] = useState({
		count: initialCount,
		liked: initialLiked,
	});
	const invalidateMe = useInvalidateMe();
	const mutation = useMutation({
		mutationFn: (liked: boolean) =>
			api.put<{
				likeCount: number;
				liked: boolean;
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
			setState({ count: data.likeCount, liked: data.liked });
			if (data.reward) {
				rewardToast(data.reward);
				invalidateMe();
			}
		},
	});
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
	const lg = size === "lg";
	return (
		<Button
			aria-label={state.liked ? "Unlike" : "Like"}
			aria-pressed={state.liked}
			// The pill keeps its surface on hover; the heart is the feedback.
			className={cn(
				lg &&
					"like-pill bg-(--like-pill-bg) hover:bg-(--like-pill-bg) dark:hover:bg-(--like-pill-bg)"
			)}
			data-tap=""
			disabled={disabled}
			onClick={() => {
				// Not disabled while saving, so the heart's pop isn't dimmed.
				if (!mutation.isPending) {
					mutation.mutate(!state.liked);
				}
			}}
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
