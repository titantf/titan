"use client";

import type { GuildPostPage } from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import {
	type InfiniteData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { LockIcon, PinIcon, PinOffIcon, ShieldMinusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { NewMark } from "@/components/site/new-mark";
import { useNewIds } from "@/components/site/section-visit";
import { errorToast } from "@/components/social/feedback";
import { useOwnLikes } from "@/components/social/like-cache";
import { PostCard } from "@/components/social/post-card";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import type { GuildFeedPost } from "./guild-composer";
import "@/announce.css";

export type GuildPostsPage = GuildPostPage<GuildFeedPost>;

/** Posts on the guild's page at first; the rest load as the reader scrolls. */
export const GUILD_POSTS_FIRST = 5;
const NEXT_PAGE = 10;

/* Only members write, so the composer and its editor load for them alone. */
const GuildComposer = dynamic(
	() => import("./guild-composer").then((m) => m.GuildComposer),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

interface PinChange {
	pinned: boolean;
	post: GuildFeedPost;
}

/**
 * The post pinned or not. The one that loses the pin waits on top of the
 * list until the next read puts it in its place.
 */
function withPin(
	data: InfiniteData<GuildPostsPage>,
	{ pinned, post }: PinChange
): InfiniteData<GuildPostsPage> {
	const before = data.pages[0]?.pinned ?? null;
	const loses = pinned ? before : post;
	const back = loses && !(pinned && loses.id === post.id) ? [loses] : [];
	const moved = new Set([post.id, loses?.id]);
	return {
		...data,
		pages: data.pages.map((page, index) => {
			const items = page.items.filter((p) => !moved.has(p.id));
			if (index > 0) {
				return { ...page, items };
			}
			return {
				...page,
				items: [...back, ...items],
				pinned: pinned ? post : null,
			};
		}),
	};
}

/** The guild's posts: first page from the server, changes made in place. */
function useGuildPosts(tag: string, initial: GuildPostsPage) {
	const queryClient = useQueryClient();
	const first = useOwnLikes(initial);
	const path = `/api/guilds/${encodeURIComponent(tag)}/posts`;
	const key = ["guilds", tag, "posts"] as const;
	const query = useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: { pageParams: [undefined], pages: [first] },
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<GuildPostsPage>(path, {
				cursor: pageParam,
				limit: pageParam ? NEXT_PAGE : GUILD_POSTS_FIRST,
			}),
		queryKey: key,
	});
	const change = (
		fn: (page: GuildPostsPage, index: number) => GuildPostsPage
	) =>
		queryClient.setQueryData<InfiniteData<GuildPostsPage>>(key, (old) =>
			old ? { ...old, pages: old.pages.map(fn) } : old
		);
	const drop = (id: string) =>
		change((page) => ({
			...page,
			items: page.items.filter((p) => p.id !== id),
			pinned: page.pinned?.id === id ? null : page.pinned,
		}));
	const add = (post: GuildFeedPost) =>
		change((page, index) =>
			index === 0
				? {
						...page,
						items: [post, ...page.items.filter((p) => p.id !== post.id)],
					}
				: page
		);
	const pin = useInstantSave<PinChange, unknown>({
		failed: ({ pinned }) =>
			pinned ? "Post was not pinned" : "Post was not unpinned",
		onSaved: (_data, { pinned }) => {
			toast.success(pinned ? "Post pinned" : "Post unpinned");
		},
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: key });
		},
		save: ({ pinned, post }) => api.put(`${path}/${post.id}/pin`, { pinned }),
		scope: key,
		views: [
			instantView<InfiniteData<GuildPostsPage>, PinChange>({
				queryKey: key,
				show: withPin,
			}),
		],
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`${path}/${id}`),
		onError: (error) => errorToast(error),
		onSuccess: (_data, id) => {
			toast.success("Post removed");
			drop(id);
		},
	});
	return { add, drop, path, pin, query, remove };
}

/**
 * The line over a card: what is special about the post on this page, and
 * pin and remove for officers and the owner. Nothing to say, no line.
 */
function PostStrip({
	isPinned,
	onPin,
	onRemove,
	pending,
	post,
}: {
	isPinned: boolean;
	onPin: (next: boolean) => void;
	onRemove: () => void;
	pending: boolean;
	post: GuildFeedPost;
}) {
	const only = post.guild?.only ?? false;
	const isNew = useNewIds().has(post.id);
	if (!(isNew || only || isPinned || post.canPin || post.canRemove)) {
		return null;
	}
	return (
		<div className="-mb-1 flex min-h-6 items-center gap-3 px-4 pt-3 text-muted-foreground text-xs">
			{isNew ? <NewMark /> : null}
			{/* Pinned to home too: the card's own line says it. */}
			{isPinned && !post.homePinned ? (
				<span className="flex items-center gap-1.5 font-semibold">
					<PinIcon aria-hidden="true" className="size-3.5" /> Pinned
				</span>
			) : null}
			{only ? (
				<span className="flex items-center gap-1.5 font-semibold">
					<LockIcon aria-hidden="true" className="size-3.5" /> Guild only
				</span>
			) : null}
			<span className="ml-auto flex items-center gap-1">
				{post.canPin ? (
					<Button
						busy={pending}
						onClick={() => onPin(!isPinned)}
						size="xs"
						variant="ghost"
					>
						{isPinned ? <PinOffIcon /> : <PinIcon />}
						{isPinned ? "Unpin" : "Pin"}
					</Button>
				) : null}
				{post.canRemove ? (
					<Button busy={pending} onClick={onRemove} size="xs" variant="ghost">
						<ShieldMinusIcon /> Remove
					</Button>
				) : null}
			</span>
		</div>
	);
}

/**
 * The posts on a guild's page (issue #688): the activity feed's composer and
 * cards, with who may read a new post, and pin and remove for officers and
 * the owner. Not drawn for a visitor while there is nothing to read.
 */
export function GuildPosts({
	initial,
	tag,
}: {
	initial: GuildPostsPage;
	tag: string;
}) {
	const { add, drop, path, pin, query, remove } = useGuildPosts(tag, initial);
	const [removing, setRemoving] = useState<GuildFeedPost | null>(null);
	const [asking, setAsking] = useState(false);
	const { pages } = query.data;
	const pinned = pages[0]?.pinned ?? null;
	const canPost = pages[0]?.viewer.canPost ?? false;
	const items = uniqueItems(pages, (p) => p.id);
	const empty = !pinned && items.length === 0;
	if (empty && !canPost) {
		return null;
	}

	const card = (post: GuildFeedPost) => (
		<div key={post.id}>
			<PostCard
				onDeleted={drop}
				post={post}
				strip={
					<PostStrip
						isPinned={post.id === pinned?.id}
						onPin={(next) => pin.mutate({ pinned: next, post })}
						onRemove={() => {
							setRemoving(post);
							setAsking(true);
						}}
						pending={remove.isPending}
						post={post}
					/>
				}
			/>
		</div>
	);

	return (
		<section
			aria-labelledby="guild-posts-title"
			className="rounded-2xl bg-card py-4 sm:py-5"
			id="posts"
		>
			<h2
				className="mb-3 px-4 font-display font-extrabold text-xl uppercase leading-none sm:px-5"
				id="guild-posts-title"
			>
				Posts
			</h2>
			{canPost ? <GuildComposer onPosted={add} path={path} /> : null}
			{pinned ? (
				<div className="mx-1 mb-1 rounded-2xl bg-muted/40">{card(pinned)}</div>
			) : null}
			<div className="px-1">{items.map(card)}</div>
			{empty ? (
				<p className="px-4 py-2 text-muted-foreground text-sm sm:px-5">
					No posts yet. Write the first one.
				</p>
			) : null}
			<div className="px-4">
				<InfiniteEnd
					count={items.length}
					noun="posts"
					query={query}
					skeletonClassName="h-24 rounded-xl"
				/>
			</div>
			<ConfirmDialog
				confirmLabel="Remove"
				description={`Hides ${removing?.author?.name ?? "this player"}'s post for everyone. The guild log shows members that you removed it.`}
				destructive
				onConfirm={() => {
					if (removing) {
						remove.mutate(removing.id);
					}
				}}
				onOpenChange={setAsking}
				open={asking}
				title="Remove this post?"
			/>
		</section>
	);
}
