"use client";

import type { HighlightResponse } from "@hype/contracts/post-extras";
import {
	POST_HIGHLIGHT_GEMS,
	POST_HIGHLIGHT_HOURS,
} from "@hype/contracts/social-limits";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SparklesIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { MenuAction } from "@/components/core/action-menu";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyText } from "@/components/core/currency-amount";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import { isHighlighted } from "./highlight-mark";
import { useApplyEdit } from "./post-edits";
import type { FeedPost } from "./types";

const PRICE = `${formatNumber(POST_HIGHLIGHT_GEMS)} gems`;

/** What the player has, against the price. */
const balanceWords = (gems: number): string =>
	gems < POST_HIGHLIGHT_GEMS
		? `You have ${countLabel(gems, "gem")}, ${formatNumber(POST_HIGHLIGHT_GEMS - gems)} short.`
		: `You have ${countLabel(gems, "gem")}.`;

/**
 * The highlight in a post's menu (#345): the author buys one for a day, and
 * staff take a running one away. Both ask first; the server checks who it is,
 * the price and that none is running.
 */
export function useHighlightMenu(
	post: FeedPost,
	onEdited?: (post: FeedPost) => void
): { actions: MenuAction[]; dialogs: ReactNode } {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const queryClient = useQueryClient();
	const router = useRouter();
	const applyEdit = useApplyEdit();
	const attempt = useAttemptKey();
	const [buying, setBuying] = useState(false);
	const [removing, setRemoving] = useState(false);
	const show = (highlightedUntil: string | null) => {
		const next = { ...post, canHighlight: false, highlightedUntil };
		onEdited?.(next);
		applyEdit(next);
	};
	// It ran out, was removed or was bought in another tab meanwhile.
	const readAgain = () => {
		queryClient.invalidateQueries({ queryKey: ["social", "feed"] });
		router.refresh();
	};
	const buy = useMutation({
		mutationFn: () => {
			const body = { gems: POST_HIGHLIGHT_GEMS };
			return api.post<HighlightResponse>(
				`/api/social/posts/${post.id}/highlight`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			errorToast(error);
			invalidateMe();
			readAgain();
		},
		onSuccess: ({ highlightedUntil }) => {
			attempt.reset();
			toast.success("Your post is highlighted");
			show(highlightedUntil);
			invalidateMe();
		},
	});
	const remove = useMutation({
		mutationFn: () =>
			api.delete(`/api/social/staff/posts/${post.id}/highlight`),
		onError: (error) => {
			errorToast(error);
			readAgain();
		},
		onSuccess: () => {
			toast.success("Highlight removed");
			show(null);
		},
	});
	const canRemove = post.canModerate && isHighlighted(post);
	const gems = me.data?.balances.gems;
	const actions: MenuAction[] = [];
	if (post.canHighlight) {
		actions.push({
			disabled: buy.isPending,
			icon: <SparklesIcon />,
			id: "highlight",
			label: "Highlight",
			onSelect: () => setBuying(true),
		});
	}
	if (canRemove) {
		actions.push({
			disabled: remove.isPending,
			icon: <SparklesIcon />,
			id: "highlight-remove",
			label: "Remove highlight",
			onSelect: () => setRemoving(true),
		});
	}
	return {
		actions,
		dialogs: (
			<>
				<ConfirmDialog
					body={
						gems === undefined ? null : (
							<p className="text-muted-foreground text-sm max-sm:text-center">
								<CurrencyText>{balanceWords(gems)}</CurrencyText>
							</p>
						)
					}
					confirmDisabled={gems === undefined || gems < POST_HIGHLIGHT_GEMS}
					confirmLabel="Highlight"
					description={`Your post gets a tinted background for ${POST_HIGHLIGHT_HOURS} hours. Its place in the feed stays the same. The gems do not come back if the post is deleted or staff remove the highlight.`}
					onConfirm={() => buy.mutate()}
					onOpenChange={setBuying}
					open={buying}
					title={`Highlight this post for ${PRICE}?`}
				/>
				<ConfirmDialog
					confirmLabel="Remove"
					description="The post stays, without its tinted background. The author gets no gems back and can't highlight this post again."
					destructive
					onConfirm={() => remove.mutate()}
					onOpenChange={setRemoving}
					open={removing}
					title="Remove this highlight?"
				/>
			</>
		),
	};
}
