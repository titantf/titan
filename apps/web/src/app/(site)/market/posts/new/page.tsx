import type { Metadata } from "next";

import { PostForm } from "@/components/market/posts/post-form";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New trade post" };

/** Make a trade post: pick what you have, what you want, preview, post. */
export default async function NewTradePostPage() {
	const me = await getMe();
	return (
		<PageContainer>
			<BackLink className="mb-3" href="/market/posts">
				All trade posts
			</BackLink>
			<PageHeader
				description="Say what you have and what you want for it. Others send you a trade offer. Nothing is held: your items stay in your inventory."
				title="New trade post"
			/>
			{me ? (
				<PostForm />
			) : (
				<SignInRequired
					callbackURL="/market/posts/new"
					description="A trade post shows items from your own inventory, so it is tied to your Steam account."
					title="Sign in to make a trade post"
				/>
			)}
		</PageContainer>
	);
}
