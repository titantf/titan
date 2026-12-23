import {
	MISSION_REVIEW_HREF,
	MISSION_SUBMISSIONS_ADMIN_PATH,
	type MissionSubmissionDetail,
} from "@hype/contracts/mission-submissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SubmissionDetail } from "@/components/admin/mission-submissions/submission-detail";
import { requireAdminRole } from "@/components/admin/require-role";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Mission review" };

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** One mission sent in: its waves, checks, file, servers and the decision. */
export default async function MissionSubmissionPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const callbackURL = `${MISSION_REVIEW_HREF}/${id}`;
	await requireAdminRole("mod", callbackURL);
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const submission = await apiGetForPage<MissionSubmissionDetail>(
		`${MISSION_SUBMISSIONS_ADMIN_PATH}/${id}`,
		undefined,
		{ callbackURL }
	);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/admin/mission-submissions">Mission reviews</BackLink>
			<SubmissionDetail initial={submission} />
		</PageContainer>
	);
}
