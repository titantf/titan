// Design preview of the feed's announcement cards with SAMPLE posts, one per
// system post kind. Development only: answers 404 in production.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/site/page-header";
import { PostCard } from "@/components/social/post-card";
import { SAMPLE_SYSTEM_POSTS, SAMPLE_USER_POST } from "./sample-posts";
import "@/announce.css";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Announcement cards preview",
};

export default function AnnouncePreview() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const [first, second, ...rest] = SAMPLE_SYSTEM_POSTS;
	return (
		<PageContainer className="max-w-[40rem] space-y-4 px-0 md:px-0">
			<h1 className="px-4 font-bold font-display text-2xl">
				Announcement cards
			</h1>
			<div data-shot="feed">
				{first ? <PostCard post={first} /> : null}
				<PostCard post={SAMPLE_USER_POST} />
				{second ? <PostCard post={second} /> : null}
				{rest.map((post) => (
					<PostCard key={post.id} post={post} />
				))}
			</div>
		</PageContainer>
	);
}
