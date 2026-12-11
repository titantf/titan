import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { PostForm } from "@/components/market/posts/post-form";
import type { TradePostDetail } from "@/components/market/posts/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Edit trade post" };

interface Props {
	params: Promise<{ id: string }>;
}

function NotEditable({
	title,
	text,
	href,
}: {
	title: string;
	text: string;
	href: Route;
}) {
	return (
		<Empty className="bg-card rounded-xl">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{text}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Link className={buttonVariants({ size: "sm" })} href={href}>
					Back to the post
				</Link>
			</EmptyContent>
		</Empty>
	);
}

/** Edit an open trade post (its owner only). Editing does not bump the post. */
export default async function EditTradePostPage({ params }: Props) {
	const { id } = await params;
	const me = await getMe();
	const back = `/market/posts/${encodeURIComponent(id)}` as Route;
	let body: React.ReactNode;
	if (me) {
		const { post } = await apiGetForPage<TradePostDetail>(
			`/api/market/posts/${encodeURIComponent(id)}`,
			undefined,
			{ callbackURL: `${back}/edit` }
		);
		if (!post.isOwner) {
			body = (
				<NotEditable
					href={back}
					text="Only the player who made a trade post can change it."
					title="This is not your post"
				/>
			);
		} else if (post.status === "open") {
			body = <PostForm initialPost={post} />;
		} else {
			body = (
				<NotEditable
					href={back}
					text="A closed or traded post cannot be changed. Make a new post instead."
					title="This post is closed"
				/>
			);
		}
	} else {
		body = (
			<SignInRequired
				callbackURL={`${back}/edit`}
				description="Only the player who made a trade post can change it."
				title="Sign in to edit this trade post"
			/>
		);
	}
	return (
		<PageContainer>
			<BackLink className="mb-3" href={back}>
				Back to the post
			</BackLink>
			<PageHeader
				description="Change what you have, what you want or the notes. Editing does not bump the post."
				title="Edit trade post"
			/>
			{body}
		</PageContainer>
	);
}
