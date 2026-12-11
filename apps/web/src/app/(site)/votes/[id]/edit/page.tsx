import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import type { VoteDetail } from "@/components/workshop/types";
import { VoteForm } from "@/components/workshop/vote-form";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export const metadata: Metadata = { title: "Edit Vote" };

export default async function EditVotePage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired callbackURL={`/votes/${id}/edit`} />
			</PageContainer>
		);
	}
	const detail = await apiGetForPage<VoteDetail>(
		`/api/workshop/votes/${id}`,
		{ view: 0 },
		{ callbackURL: `/votes/${id}/edit` }
	);
	if (!detail.permissions.canEdit) {
		redirect(`/votes/${id}`);
	}
	return (
		<PageContainer className="max-w-4xl">
			<BackLink href={`/votes/${id}`}>{detail.vote.title}</BackLink>
			<PageHeader title="Edit Vote" />
			<VoteForm
				hasResponses={detail.stats.votes + detail.stats.votingTickets > 0}
				initial={detail}
			/>
		</PageContainer>
	);
}
