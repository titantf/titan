import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { PostInsightsPage } from "@/components/social/insights/post-insights-page";
import { postHref } from "@/components/social/post-href";
import type { PostDetailResponse } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

interface Props {
	params: Promise<{ id: string }>;
}

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Post insights",
};

/** All insights of a post (#790): its author and staff, else a 404. */
export default async function PostInsightsRoute({ params }: Props) {
	const { id } = await params;
	const data = OBJECT_ID_RE.test(id)
		? await apiGetOrNull<PostDetailResponse>(`/api/social/posts/${id}`)
		: null;
	if (!data?.insights) {
		notFound();
	}
	return (
		<PageContainer className="max-w-3xl">
			<BackLink className="mb-3" href={postHref(id)}>
				Post
			</BackLink>
			<PostInsightsPage own={data.insights === "author"} post={data.post} />
		</PageContainer>
	);
}
