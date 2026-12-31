import type { Metadata } from "next";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { CollectionForm } from "@/components/workshop/collection-form";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Put your favourite workshop submissions together in a list and share it.",
	path: "/workshop/collections/new",
	title: "New collection",
});

export default async function NewCollectionPage() {
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL="/workshop/collections/new"
					description="Sign in with Steam to make a collection."
				/>
			</PageContainer>
		);
	}
	return (
		<PageContainer className="max-w-5xl">
			<BackLink className="mb-4" href="/workshop/collections">
				Collections
			</BackLink>
			<PageHeader
				description="Name it first. You add submissions from their own pages afterwards, with Add to collection."
				title="New collection"
			/>
			<CollectionForm />
		</PageContainer>
	);
}
