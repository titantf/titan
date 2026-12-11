import { buttonVariants } from "@hype/ui/components/button";
import { BookOpenIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ChallengesHub } from "@/components/challenges/challenges-hub";
import { CommunityCard } from "@/components/challenges/community-card";
import type { CommunityOverview, Hub } from "@/components/challenges/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Browse for new challenges, or check the progress of your existing ones!",
	title: "Challenges",
};

export default async function ChallengesPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const code = typeof params.code === "string" ? params.code : undefined;
	const me = await getMe();
	const [hub, community] = await Promise.all([
		me
			? apiGetForPage<Hub>("/api/challenges/hub", undefined, {
					callbackURL: "/challenges",
				})
			: null,
		// The community card is optional: hide it when it can't load.
		apiGetOrNull<CommunityOverview>("/api/challenges/community").catch(
			() => null
		),
	]);

	return (
		<PageContainer className="space-y-6">
			<PageHeader
				actions={
					<Link
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href="/challenges/law-modules"
					>
						<BookOpenIcon /> LAW modules
					</Link>
				}
				description="Browse for new challenges, or check the progress of your existing ones."
				title="Challenges"
			/>
			{community ? <CommunityCard data={community} /> : null}
			{hub ? (
				<ChallengesHub
					initial={hub}
					initialCode={code}
					query={searchQueryOf(params)}
				/>
			) : (
				<SignInRequired
					callbackURL={
						code
							? `/challenges?code=${encodeURIComponent(code)}`
							: "/challenges"
					}
					description="Accept challenge sets, redeem event codes and follow your progress across our servers."
					title="Sign in to track challenges"
				/>
			)}
		</PageContainer>
	);
}
