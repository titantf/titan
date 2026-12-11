import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { MyVotesTable } from "@/components/workshop/my-votes";
import type { MyVotesPage } from "@/components/workshop/types";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "My Votes" };

export default async function MyVotesRoute() {
	const me = await getMe();
	// A failed first page renders the client's retryable error state.
	const initial = me
		? await apiGet<MyVotesPage>("/api/workshop/votes/mine", {
				limit: 50,
			}).catch(() => null)
		: null;
	return (
		<PageContainer>
			<PageHeader
				actions={
					<Link className={cn(buttonVariants())} href="/votes/new">
						<PlusIcon />
						New Vote
					</Link>
				}
				description="Votes you created."
				title="My Votes"
			/>
			{me ? (
				<MyVotesTable initial={initial} />
			) : (
				<SignInRequired callbackURL="/votes/my" />
			)}
		</PageContainer>
	);
}
