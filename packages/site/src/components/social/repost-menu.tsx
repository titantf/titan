"use client";

import type { RepostResult } from "@hype/contracts/social";
import {
	type InfiniteData,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { QuoteIcon, Repeat2Icon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ComponentProps, useState } from "react";
import { ActionMenu, type MenuAction } from "@/components/core/action-menu";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import { useRefreshPostPage, withChangedPost } from "./post-edits";
import { answered, pressed, type Shares } from "./repost-shares";
import type { FeedPage, FeedPost } from "./types";

/* The composer comes with it, so it loads on the first "Quote". */
const QuoteDialog = dynamic(
	() => import("./quote-dialog").then((m) => m.QuoteDialog),
	{ ssr: false }
);

const LIMITED = "The author limits who can repost and quote this";

const FEED = ["social", "feed"] as const;
/** These keep the order they were opened with, so they are not read again. */
const RANKED: unknown[] = ["foryou", "trending"];

interface RepostMenuProps {
	/** Shown by the button at once. */
	onShares: (shares: Shares) => void;
	post: FeedPost;
	shares: Shares;
	trigger: ComponentProps<typeof ActionMenu>["trigger"];
}

/** Keeps the button and every loaded feed on the same counts. */
function useShowShares({
	onShares,
	post,
}: Pick<RepostMenuProps, "onShares" | "post">) {
	const queryClient = useQueryClient();
	return (shares: Shares) => {
		onShares(shares);
		queryClient.setQueriesData<InfiniteData<FeedPage>>(
			{ queryKey: FEED },
			(data) => withChangedPost(data, post.id, (it) => ({ ...it, ...shares }))
		);
	};
}

/**
 * Repost or undo. The PUT carries the state wanted, so a second press or a
 * retry never doubles it. The count changes at once and goes back if the
 * server says no.
 */
function useSaveRepost({
	onShares,
	post,
	shares,
}: Pick<RepostMenuProps, "onShares" | "post" | "shares">) {
	const queryClient = useQueryClient();
	const show = useShowShares({ onShares, post });
	const refreshPage = useRefreshPostPage();
	return useMutation<RepostResult, Error, boolean, { before: Shares }>({
		mutationFn: (reposted) =>
			api.put<RepostResult>(`/api/social/posts/${post.id}/repost`, {
				reposted,
			}),
		onError: (error, _reposted, context) => {
			if (context) {
				show(context.before);
			}
			errorToast(error, "Could not save your repost. Try again.");
		},
		onMutate: (reposted) => {
			show(pressed(shares, reposted));
			return { before: shares };
		},
		onSuccess: (result) => {
			show(answered(shares, result));
			toast.success(result.reposted ? "Reposted" : "Repost removed");
			// It joins (or leaves) the lists the next time each one loads: one
			// that is being read does not reorder, so a wrong press can be
			// undone right there.
			queryClient.invalidateQueries({
				predicate: ({ queryKey }) => !RANKED.includes(queryKey[3]),
				queryKey: FEED,
				refetchType: "none",
			});
			if (post.guild) {
				queryClient.invalidateQueries({
					queryKey: ["guilds", post.guild.tag, "posts"],
					refetchType: "none",
				});
			}
			refreshPage();
		},
	});
}

/** The repost button's menu, on phones a bottom sheet: Repost and Quote. */
export function RepostMenu({
	onShares,
	post,
	shares,
	trigger,
}: RepostMenuProps) {
	const signedIn = Boolean(useMe().data);
	const show = useShowShares({ onShares, post });
	const save = useSaveRepost({ onShares, post, shares });
	const refreshPage = useRefreshPostPage();
	const [quoting, setQuoting] = useState<boolean | null>(null);
	const limited = signedIn && !post.canShare;

	/** Signed out, both rows say what is missing. */
	const asPlayer = (act: () => void) => () => {
		if (signedIn) {
			act();
		} else {
			toast.error("Sign in with Steam first.");
		}
	};

	const repost: MenuAction = shares.reposted
		? {
				disabled: save.isPending,
				icon: <Repeat2Icon />,
				id: "undo",
				label: "Undo repost",
				onSelect: () => save.mutate(false),
			}
		: {
				disabled: save.isPending || limited,
				heading: limited ? LIMITED : undefined,
				icon: <Repeat2Icon />,
				id: "repost",
				label: "Repost",
				onSelect: asPlayer(() => save.mutate(true)),
			};
	const quote: MenuAction = {
		disabled: limited,
		heading: limited && shares.reposted ? LIMITED : undefined,
		icon: <QuoteIcon />,
		id: "quote",
		label: "Quote",
		onSelect: asPlayer(() => setQuoting(true)),
	};

	return (
		<>
			<ActionMenu actions={[repost, quote]} title="Repost" trigger={trigger} />
			{quoting === null ? null : (
				<QuoteDialog
					onOpenChange={setQuoting}
					onPosted={(written) => {
						// A quote only a guild can read is not counted.
						if (!written.guild?.only) {
							show({ ...shares, quoteCount: shares.quoteCount + 1 });
							refreshPage();
						}
					}}
					open={quoting}
					post={post}
				/>
			)}
		</>
	);
}
