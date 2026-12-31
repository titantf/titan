import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SubmissionForm } from "@/components/workshop/submission-form";
import type { WorkshopDetail } from "@/components/workshop/types";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const metadata: Metadata = { ...NOINDEX, title: "Edit submission" };

export default async function EditSubmissionPage({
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
				<SignInRequired callbackURL={`/workshop/${id}/edit`} />
			</PageContainer>
		);
	}
	const detail = await apiGetForPage<WorkshopDetail>(
		`/api/workshop/submissions/${id}`,
		{ view: 0 },
		{ callbackURL: `/workshop/${id}/edit` }
	);
	if (!detail.permissions.canEdit) {
		redirect(`/workshop/${id}`);
	}
	return (
		<PageContainer className="max-w-5xl">
			<BackLink href={`/workshop/${id}`}>{detail.submission.title}</BackLink>
			<PageHeader title="Edit submission" />
			<SubmissionForm initial={detail} />
		</PageContainer>
	);
}
