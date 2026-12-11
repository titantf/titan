import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { SubmissionDetailView } from "@/components/workshop/submission-detail";
import type { WorkshopDetail } from "@/components/workshop/types";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { id } = await params;
	await redirectLegacyId("workshop", id, (to) => `/workshop/${to}`);
	if (!OBJECT_ID.test(id)) {
		return { title: "Workshop" };
	}
	// Same request as the page (no `view: 0`): apiGet dedupes it per render,
	// so the detail is fetched — and the view counted — once.
	const detail = await apiGetOrNull<WorkshopDetail>(
		`/api/workshop/submissions/${id}`
	);
	return detail
		? {
				description: detail.submission.description.slice(0, 250),
				title: `${detail.submission.title} - Workshop`,
			}
		: { title: "Workshop" };
}

export default async function SubmissionPage({ params }: Props) {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<WorkshopDetail>(
		`/api/workshop/submissions/${id}`,
		undefined,
		{ callbackURL: `/workshop/${id}` }
	);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink className="mb-4" href="/workshop">
				Workshop
			</BackLink>
			<SubmissionDetailView initial={detail} />
		</PageContainer>
	);
}
