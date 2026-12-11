"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { api } from "@/lib/api-client";

import { MiniItem } from "../item-tile";
import type { TradePost, TradePostPage } from "./types";
import { POSTS_KEY, postHref } from "./types";

const STRIP_POSTS = 3;

/** One post in a strip: who, the first tiles of each side, a link to the post. */
function StripRow({ post }: { post: TradePost }) {
	const has = post.has.items.filter((entry) => !entry.gone).slice(0, 3);
	const wants = post.wants.filter((w) => w.kind === "item").slice(0, 3);
	const open = post.wants.some((w) => w.kind !== "item");
	return (
		<li>
			<Link
				className="bg-tint hover:bg-tint-strong focus-visible:ring-ring flex items-center gap-2 rounded-lg p-2 text-sm outline-none focus-visible:ring-2"
				href={postHref(post)}
				prefetch={false}
			>
				<span className="min-w-0 flex-1 truncate">
					<span className="font-medium">{post.user.name}</span>
					<span className="text-muted-foreground"> has</span>
				</span>
				<span className="flex shrink-0 items-center gap-1">
					{has.map((entry) => (
						<MiniItem
							className="size-8"
							item={entry.item}
							key={entry.inventoryItemId}
						/>
					))}
					<ArrowRightIcon
						aria-label="wants"
						className="text-muted-foreground size-4"
						role="img"
					/>
					{wants.map((want, i) => (
						<MiniItem
							className="size-8"
							item={want.item}
							key={want.item?.id ?? `w-${String(i)}`}
						/>
					))}
					{wants.length === 0 || open ? (
						<span className="text-muted-foreground text-xs">
							{wants.length === 0 ? "offers" : "+ more"}
						</span>
					) : null}
				</span>
			</Link>
		</li>
	);
}

function Strip({
	title,
	query,
	href,
	queryKey,
}: {
	title: string;
	query: Record<string, string>;
	/** The board with the same filter. */
	href: Route;
	queryKey: readonly unknown[];
}) {
	const posts = useQuery({
		queryFn: () =>
			api.get<TradePostPage>("/api/market/posts", {
				...query,
				limit: STRIP_POSTS,
			}),
		queryKey: [...POSTS_KEY, "strip", ...queryKey],
		staleTime: 60_000,
	});
	// A side strip: nothing while loading, nothing on an error, nothing when
	// there is no post. The page it sits on works without it.
	if (!posts.data || posts.data.items.length === 0) {
		return null;
	}
	return (
		<section aria-label={title} className="bg-card space-y-2 rounded-xl p-3">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="text-sm font-semibold">{title}</h2>
				<Link className="text-sm underline underline-offset-2" href={href}>
					{posts.data.nextCursor ? "See all on the board" : "Open the board"}
				</Link>
			</div>
			<p className="text-muted-foreground text-xs">
				Trade post: open to offers. Send an offer and the poster decides.
			</p>
			<ul className="space-y-1">
				{posts.data.items.map((post) => (
					<StripRow key={post.id} post={post} />
				))}
			</ul>
		</section>
	);
}

const boardLink = (params: Record<string, string>) =>
	`/market/posts?${new URLSearchParams(params)}` as Route;

/** Marketplace item page: open trade posts that have or want this item. Renders nothing when there are none. */
export function ItemTradePosts({
	itemId,
	itemName,
}: {
	itemId: string;
	itemName?: string;
}) {
	return (
		<Strip
			href={boardLink({ item: itemId, ...(itemName ? { itemName } : {}) })}
			query={{ item: itemId }}
			queryKey={["item", itemId]}
			title="Trade posts with this item"
		/>
	);
}

/** Profile: this player's open trade posts. Renders nothing when there are none. */
export function PlayerTradePosts({
	steamId,
	name,
}: {
	steamId: string;
	name?: string;
}) {
	return (
		<Strip
			href={boardLink({ user: steamId, ...(name ? { userName: name } : {}) })}
			query={{ user: steamId }}
			queryKey={["user", steamId]}
			title={name ? `${name}'s trade posts` : "This player's trade posts"}
		/>
	);
}
