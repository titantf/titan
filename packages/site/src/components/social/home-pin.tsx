"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PinIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import type { FeedPost } from "./types";

/**
 * Staff pin a post to the top of the home feed, or unpin it (#811). Every
 * feed list is read again afterwards (also the ones Back and Forward show),
 * so no tab keeps an old pin, and so are the pages the server drew: the
 * post's own page and the dialog over the feed (#1575). `onPinned` hears of
 * it first.
 */
export function useHomePin(
	post: FeedPost,
	onPinned?: (pinned: boolean) => void
) {
	const queryClient = useQueryClient();
	const router = useRouter();
	return useMutation({
		mutationFn: (pinned: boolean) =>
			api.put<{ pinned: boolean }>(`/api/social/staff/posts/${post.id}/pin`, {
				pinned,
			}),
		onError: (error) => errorToast(error),
		onSuccess: async ({ pinned }) => {
			onPinned?.(pinned);
			toast.success(pinned ? "Pinned to home" : "Unpinned from home");
			router.refresh();
			await queryClient.invalidateQueries({ queryKey: ["social", "feed"] });
		},
	});
}

/** Guild-only posts and guestbook posts (#1552) stay off home. */
export const canPinToHome = (post: FeedPost): boolean =>
	post.canModerate &&
	post.deleted === 0 &&
	!(post.guild?.only || post.guestbook);

/**
 * The post as its card shows it: a pin or unpin made from the card's menu
 * counts at once (#1575), until the server sends the post with another state.
 */
export function useShownPin(post: FeedPost) {
	const sent = Boolean(post.homePinned);
	const [shown, setShown] = useState({ pinned: sent, sent });
	if (shown.sent !== sent) {
		setShown({ pinned: sent, sent });
	}
	return {
		onPinned: (pinned: boolean) => setShown({ pinned, sent }),
		post: shown.pinned === sent ? post : { ...post, homePinned: shown.pinned },
	};
}

/** The line over a pinned post, drawn by its card wherever it shows. */
export function HomePinnedLine() {
	return (
		<div
			className="-mb-2 flex min-h-6 items-center gap-1.5 px-4 pt-3 font-semibold text-muted-foreground text-xs"
			data-home-pin=""
		>
			<PinIcon aria-hidden="true" className="size-3.5" />
			Pinned
		</div>
	);
}
