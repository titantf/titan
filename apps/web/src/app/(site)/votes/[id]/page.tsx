import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import type { CommentPage, VoteDetail } from "@/components/workshop/types";
import { VoteDetailView } from "@/components/workshop/vote-detail";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { id } = await params;
	await redirectLegacyId("vote", id, (to) => `/votes/${to}`);
	if (!OBJECT_ID.test(id)) {
		return { title: "Votes" };
	}
	// Same request as the page (no `view: 0`): apiGet dedupes it per render,
	// so the detail is fetched — and the view counted — once.
	const detail = await apiGetOrNull<VoteDetail>(`/api/workshop/votes/${id}`);
	return detail
		? {
				description: detail.vote.description.slice(0, 250),
				title: `${detail.vote.title} - Votes`,
			}
		: { title: "Votes" };
}

export default async function VotePage({ params }: Props) {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const [detail, comments] = await Promise.all([
		apiGetForPage<VoteDetail>(`/api/workshop/votes/${id}`, undefined, {
			callbackURL: `/votes/${id}`,
		}),
		// The client shows a retryable error if the first page fails.
		apiGetOrNull<CommentPage>(`/api/workshop/votes/${id}/comments`).catch(
			() => null
		),
	]);
	return (
		<PageContainer>
			<BackLink className="mb-4" href="/votes">
				Votes
			</BackLink>
			<VoteDetailView initial={detail} initialComments={comments} />
		</PageContainer>
	);
}
