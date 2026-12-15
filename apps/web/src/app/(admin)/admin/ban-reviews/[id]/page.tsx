import type { BanReviewDetail } from "@hype/contracts/ban-reviews";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BanReviewDetailView } from "@/components/admin/ban-reviews/review-detail";
import { requireAdminRole } from "@/components/admin/require-role";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Ban review" };

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** One ban review: the ban, every vote and reason, and the vote form (mod+). */
export default async function BanReviewPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole("mod", `/admin/ban-reviews/${id}`);
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const review = await apiGetForPage<BanReviewDetail>(
		`/api/admin/ban-reviews/${id}`,
		undefined,
		{ callbackURL: `/admin/ban-reviews/${id}` }
	);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/admin/ban-reviews">Ban reviews</BackLink>
			<BanReviewDetailView initial={review} viewerRole={me.user.role} />
		</PageContainer>
	);
}
