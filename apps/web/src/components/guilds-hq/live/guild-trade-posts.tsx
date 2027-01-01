"use client";

import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { PostCard } from "@/components/market/posts/post-card";
import {
	POSTS_KEY,
	type TradePost,
	type TradePostPage,
} from "@/components/market/posts/types";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";

/** Trade posts on the guild page at first; the page asks for as many. */
export const GUILD_TRADE_POSTS = 5;

/**
 * The open trade posts that only the viewer's guild sees (#6340), on the page
 * of that guild. Not drawn while there is none.
 */
export function GuildTradePosts({
	initial,
}: {
	initial: TradePostPage | null;
}) {
	const { items, query } = useCursorList<TradePost>({
		initial: initial ?? undefined,
		params: { guild: "1", limit: GUILD_TRADE_POSTS },
		path: "/api/market/posts",
		queryKey: [...POSTS_KEY, "guild"],
	});
	if (items.length === 0) {
		return null;
	}
	return (
		<section
			aria-labelledby="guild-trade-posts-title"
			className="space-y-4"
			id="trade-posts"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="guild-trade-posts-title"
				>
					Trade posts
				</h2>
				<Link
					className={buttonVariants({ size: "sm", variant: "secondary" })}
					href={"/market/posts/new?for=guild" as Route}
				>
					New trade post
				</Link>
			</div>
			<ul className="space-y-3">
				{items.map((post) => (
					<li key={post.id}>
						<PostCard post={post} />
					</li>
				))}
			</ul>
			<LoadMore inPanel noun="trade posts" query={query} />
		</section>
	);
}
