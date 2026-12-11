import { buttonVariants } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
	boardParams,
	filtersFromSearch,
} from "@/components/market/posts/board-query";
import { PostsBoard } from "@/components/market/posts/posts-board";
import type { TradePostPage } from "@/components/market/posts/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Post what you have and what you want. Other players send you a trade offer.",
	title: "Trade posts",
};

/** The trade posts board: every open post, recently bumped first. */
export default async function TradePostsPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const [search, me] = await Promise.all([searchParams, getMe()]);
	const filters = filtersFromSearch(search, Boolean(me));
	const initial = await apiGetForPage<TradePostPage>(
		"/api/market/posts",
		boardParams(filters),
		{ callbackURL: "/market/posts" }
	);
	return (
		<PageContainer>
			<BackLink className="mb-3" href="/market">
				Marketplace
			</BackLink>
			<PageHeader
				actions={
					me ? (
						<>
							<Link
								className={buttonVariants({ size: "sm", variant: "secondary" })}
								href="/market/posts/mine"
							>
								My posts
							</Link>
							<Link
								className={buttonVariants({ size: "sm" })}
								href="/market/posts/new"
							>
								<PlusIcon aria-hidden="true" data-icon="inline-start" />
								New trade post
							</Link>
						</>
					) : (
						<SteamSignInButton callbackURL="/market/posts" />
					)
				}
				description="Post what you have and what you want for it. Others send you a trade offer and you pick. A trade post is open to offers; a Marketplace listing sells at once for a fixed price."
				title="Trade posts"
			/>
			<PostsBoard initial={initial} initialFilters={filters} />
		</PageContainer>
	);
}
