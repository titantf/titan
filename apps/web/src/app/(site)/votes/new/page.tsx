import type { Metadata } from "next";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { VoteForm } from "@/components/workshop/vote-form";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New Vote" };

export default async function NewVotePage() {
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer className="max-w-4xl">
				<SignInRequired
					callbackURL="/votes/new"
					description="Sign in with Steam to create a vote."
				/>
			</PageContainer>
		);
	}
	return (
		<PageContainer className="max-w-4xl">
			<BackLink href="/votes">Votes</BackLink>
			<PageHeader
				description="Creating a vote costs 1 voting ticket."
				title="New Vote"
			/>
			<VoteForm />
		</PageContainer>
	);
}
