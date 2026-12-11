import type { Metadata } from "next";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { CollectionForm } from "@/components/workshop/collection-form";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New collection" };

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
