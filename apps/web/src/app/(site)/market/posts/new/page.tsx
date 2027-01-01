import type { Metadata, Route } from "next";

import { BOARD_HREF } from "@/components/market/posts/board-query";
import { PostForm } from "@/components/market/posts/post-form";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Say what you have and what you want for it, and get trade offers from other Titan players.",
	path: "/market/posts/new",
	title: "New trade post",
});

const ITEM_ID = /^[0-9a-f]{24}$/i;

/**
 * Make a trade post: pick what you have, what you want, preview, post.
 * `?item=<id>` starts with that item of yours (#4585), `?for=guild` with a post
 * for the members of your guild alone (#6340).
 */
export default async function NewTradePostPage({
	searchParams,
}: {
	searchParams: Promise<{
		for?: string | string[];
		item?: string | string[];
	}>;
}) {
	const [{ for: audience, item }, me] = await Promise.all([
		searchParams,
		getMe(),
	]);
	const startItem =
		typeof item === "string" && ITEM_ID.test(item) ? item : undefined;
	const forGuild = audience === "guild";
	const asked = new URLSearchParams({
		...(forGuild ? { for: "guild" } : {}),
		...(startItem ? { item: startItem } : {}),
	}).toString();
	return (
		<PageContainer>
			<BackLink className="mb-3" href={BOARD_HREF as Route}>
				The Outpost
			</BackLink>
			<PageHeader
				description="Say what you have and what you want for it. Others send you a trade offer. Nothing is held: your items stay in your inventory."
				title="New trade post"
			/>
			{me ? (
				<PostForm
					forGuild={forGuild}
					key={asked || "new"}
					startItem={startItem}
				/>
			) : (
				<SignInRequired
					callbackURL={
						asked ? `/market/posts/new?${asked}` : "/market/posts/new"
					}
					description="A trade post shows items from your own inventory, so it is tied to your Steam account."
					title="Sign in to make a trade post"
				/>
			)}
		</PageContainer>
	);
}
