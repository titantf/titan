import { CONTESTS_PATH } from "@hype/contracts/art-contests";
import type { ContestsPage } from "@hype/contracts/art-contests-schemas";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";

import { ContestCard } from "@/components/contests/contest-card";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PageLinks, pageParam } from "@/components/support/page-links";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const TITLE = "Art contests";
const DESCRIPTION =
	"Send in your own art, vote for the best picture and see the winners. The winning art goes on titan.tf.";

export const metadata: Metadata = pageMetadata({
	description: DESCRIPTION,
	path: "/contests",
	title: TITLE,
});

/** Every art contest, newest first (titantf/titan#404). */
export default async function ArtContestsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const contests = await apiGet<ContestsPage>(CONTESTS_PATH, {
		page: pageParam((await searchParams).page),
	});
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: TITLE, path: "/contests" }])} />
			<PageHeader description={DESCRIPTION} title={TITLE} />
			{contests.items.length === 0 ? (
				<Empty className="bg-card py-12">
					<EmptyHeader>
						<EmptyTitle>No contests</EmptyTitle>
						<EmptyDescription>
							Staff start a contest from time to time. It shows here.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="space-y-4">
					<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{contests.items.map((contest) => (
							<ContestCard contest={contest} key={contest.id} />
						))}
					</div>
					<PageLinks
						page={contests.page}
						pages={contests.pages}
						pathname="/contests"
					/>
				</div>
			)}
		</PageContainer>
	);
}
