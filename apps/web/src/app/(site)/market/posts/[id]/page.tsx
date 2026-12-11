import type { Metadata } from "next";
import { cache } from "react";

import { PostDetail } from "@/components/market/posts/post-detail";
import type {
	TradePostDetail,
	TradePostPage,
} from "@/components/market/posts/types";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ id: string }>;
}

const SIMILAR_POSTS = 4;

/** Request-cached so metadata and page share one fetch; unknown posts → 404. */
const load = cache((ref: string) =>
	apiGetForPage<TradePostDetail>(
		`/api/market/posts/${encodeURIComponent(ref)}`,
		undefined,
		{ callbackURL: `/market/posts/${ref}` }
	)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { post } = await load((await params).id);
	return {
		description:
			"A trade post on titan.tf: what a player has and what they want for it.",
		title: `Trade post by ${post.user.name}`,
	};
}

/** One trade post, by id or by its short share code. */
export default async function TradePostDetailPage({ params }: Props) {
	const detail = await load((await params).id);
	const { post } = detail;
	// The poster's other open posts (the strip under the post). A failure here
	// must not take the page down: the post itself is what was asked for.
	const others = post.user.steamId
		? await apiGetOrNull<TradePostPage>("/api/market/posts", {
				limit: SIMILAR_POSTS + 1,
				user: post.user.steamId,
			}).catch(() => null)
		: null;
	const similar = (others?.items ?? [])
		.filter((other) => other.id !== post.id)
		.slice(0, SIMILAR_POSTS);
	return <PostDetail initial={detail} similar={similar} />;
}
