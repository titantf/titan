import type { Metadata } from "next";
import { cache } from "react";

import { BOARD_HREF } from "@/components/market/posts/board-query";
import { PostDetail } from "@/components/market/posts/post-detail";
import type {
	TradePostDetail,
	TradePostPage,
} from "@/components/market/posts/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { describe, pageMetadata } from "@/lib/seo";
import {
	tradePostDescription,
	tradePostTitle,
} from "@/lib/seo-schema-workshop";

interface Props {
	params: Promise<{ id: string }>;
}

const SIMILAR_POSTS = 4;

/**
 * Request-cached so metadata and page share one fetch. A malformed ref, an
 * unknown post, one staff closed (for anyone but its owner and staff) or one of
 * a guild the viewer is not in → 404.
 */
const load = cache((ref: string) =>
	apiGetForPage<TradePostDetail>(
		`/api/market/posts/${encodeURIComponent(ref)}`,
		undefined,
		{ callbackURL: `/market/posts/${ref}` }
	)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { post } = await load((await params).id);
	return pageMetadata({
		description: describe(tradePostDescription(post)),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		// A closed or traded post is no longer on offer, and one for a guild
		// alone (#6340) is not for search engines.
		noindex: post.status !== "open" || post.guildOnly === true,
		path: `/market/posts/${post.code}`,
		title: `${tradePostTitle(post)} · Trade posts`,
	});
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
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Market", path: "/market" },
					{ name: "The Outpost", path: BOARD_HREF },
					{ name: tradePostTitle(post), path: `/market/posts/${post.code}` },
				])}
			/>
			<PostDetail initial={detail} similar={similar} />
		</>
	);
}
