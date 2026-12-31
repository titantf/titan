import type { Metadata } from "next";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { VoteForm } from "@/components/workshop/vote-form";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Ask the Titan community a question and let everybody vote on it.",
	path: "/forum/votes/new",
	title: "New vote",
});

export default async function NewVotePage() {
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer className="max-w-4xl">
				<SignInRequired
					callbackURL="/forum/votes/new"
					description="Sign in with Steam to create a vote."
				/>
			</PageContainer>
		);
	}
	return (
		<PageContainer className="max-w-4xl">
			<BackLink href="/forum/votes">Votes</BackLink>
			<PageHeader
				description="Creating a vote costs 1 voting ticket."
				title="New vote"
			/>
			<VoteForm />
		</PageContainer>
	);
}
