// Legacy: the "Daily Tasks" modal (home.php / forum.php) + collect_daily*.php.
import type { Metadata } from "next";

import { Dailies } from "@/components/progression/dailies";
import type { DailiesState } from "@/components/progression/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Complete daily tasks to earn gems.",
	title: "Daily Tasks",
};

export default async function DailiesPage() {
	const me = await getMe();
	const initial = me
		? await apiGetForPage<DailiesState>("/api/progression/dailies", undefined, {
				callbackURL: "/dailies",
			})
		: null;
	return (
		<PageContainer>
			<PageHeader
				description="Complete tasks every day to earn gems."
				title="Daily tasks"
			/>
			{initial ? (
				<Dailies initial={initial} />
			) : (
				<SignInRequired
					callbackURL="/dailies"
					description="Sign in to complete daily tasks and earn gems."
					title="Sign in to collect daily rewards"
				/>
			)}
		</PageContainer>
	);
}
