import { buttonVariants } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { MyPosts } from "@/components/market/posts/my-posts";
import type { TradePostPage } from "@/components/market/posts/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "My trade posts" };

/** The signed-in player's own trade posts, in every state. */
export default async function MyTradePostsPage() {
	const me = await getMe();
	const initial = me
		? await apiGetForPage<TradePostPage>("/api/market/posts/mine", undefined, {
				callbackURL: "/market/posts/mine",
			})
		: null;
	return (
		<PageContainer>
			<BackLink className="mb-3" href="/market/posts">
				All trade posts
			</BackLink>
			<PageHeader
				actions={
					me ? (
						<Link
							className={buttonVariants({ size: "sm" })}
							href="/market/posts/new"
						>
							<PlusIcon aria-hidden="true" data-icon="inline-start" />
							New trade post
						</Link>
					) : null
				}
				description="Bump a post to put it back on top of the board: once every 60 minutes per post, free. Posts close after 14 days without a bump."
				title="My trade posts"
			/>
			{initial ? (
				<MyPosts initial={initial} />
			) : (
				<SignInRequired
					callbackURL="/market/posts/mine"
					description="Your trade posts are tied to your Steam account."
					title="Sign in to see your trade posts"
				/>
			)}
		</PageContainer>
	);
}
