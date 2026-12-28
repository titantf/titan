import { plainText } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { SubmissionDetailView } from "@/components/workshop/submission-detail";
import type { WorkshopDetail } from "@/components/workshop/types";
import { apiGetForPage } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";
import { describe, pageMetadata } from "@/lib/seo";
import {
	isHiddenSubmission,
	submissionKind,
	submissionNode,
	workshopDescription,
} from "@/lib/seo-schema-workshop";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * The submission for metadata and page: an old numeric link redirects, a
 * malformed or unknown id (or a deleted one, for anyone but staff) is a
 * 404. One request per render (apiGet dedupes it), so the view is counted once.
 */
const load = cache(async (id: string) => {
	await redirectLegacyId("workshop", id, (to) => `/workshop/${to}`);
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	return await apiGetForPage<WorkshopDetail>(
		`/api/workshop/submissions/${id}`,
		undefined,
		{ callbackURL: `/workshop/${id}` }
	);
});

/** The author's write-up as plain text, spoilers masked. */
const bodyText = ({ submission }: WorkshopDetail) =>
	htmlToPlainText(submission.descriptionHtml);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const detail = await load((await params).id);
	const { submission } = detail;
	return pageMetadata({
		description: describe(workshopDescription(detail, bodyText(detail))),
		// opengraph-image.tsx draws it.
		image: null,
		// Deleted (only staff still open it) or closed by a moderator.
		noindex: isHiddenSubmission(detail),
		path: `/workshop/${submission.id}`,
		title: `${plainText(submission.title)} (${submissionKind(detail)}) · Workshop`,
	});
}

export default async function SubmissionPage({ params }: Props) {
	const detail = await load((await params).id);
	const { submission } = detail;
	const crumbs = breadcrumbList([
		{ name: "Workshop", path: "/workshop" },
		{ name: plainText(submission.title), path: `/workshop/${submission.id}` },
	]);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={
					isHiddenSubmission(detail)
						? crumbs
						: [submissionNode(detail, bodyText(detail)), crumbs]
				}
			/>
			<BackLink className="mb-4" href="/workshop">
				Workshop
			</BackLink>
			<SubmissionDetailView initial={detail} />
		</PageContainer>
	);
}
