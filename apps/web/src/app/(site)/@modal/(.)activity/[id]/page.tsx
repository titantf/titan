import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { Metadata } from "next";
import { cache } from "react";
import { hasInsights, PostView, postMode } from "@/components/social/post-view";
import type { PostDetailResponse } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";
import { redirectReply } from "@/lib/reply-page";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

interface Props {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ edit?: string; source?: string }>;
}

const load = cache((id: string) =>
	OBJECT_ID_RE.test(id)
		? apiGetOrNull<PostDetailResponse>(`/api/social/posts/${id}`)
		: Promise.resolve(null)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await load((await params).id);
	if (!data) {
		return { title: "Post not found" };
	}
	const name = plainPlayerName(data.post.author?.name);
	return { title: name ? `${name}'s Post` : "Post" };
}

/**
 * The post page (activity/[id]/page.tsx) in the dialog over the feed
 * (#175): the same post, modes and reply bar, without the page's Back link
 * (the dialog closes instead).
 */
export default async function PostModalPage({ params, searchParams }: Props) {
	const { id } = await params;
	await redirectLegacyId("post", id, (to) => `/activity/${to}`);
	const data = await load(id);
	if (!data) {
		await redirectReply(id);
		return (
			<p className="py-6 text-muted-foreground">
				This post was deleted or never existed.
			</p>
		);
	}
	const mode = postMode(data, await searchParams);
	return (
		<div data-post-wide={hasInsights(data, mode) ? "" : undefined}>
			<PostView data={data} mode={mode} />
		</div>
	);
}
