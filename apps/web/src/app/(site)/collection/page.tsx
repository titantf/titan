import type { Metadata } from "next";

import { CollectionBook } from "@/components/inventory/collection-book";
import { UserSearch } from "@/components/inventory/user-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Your collection book and checklist.",
	title: "Collection",
};

export default async function CollectionPage({
	searchParams,
}: {
	searchParams: Promise<{ view?: string }>;
}) {
	const [{ view }, me] = await Promise.all([searchParams, getMe()]);
	return (
		<PageContainer>
			{me ? (
				<div className="space-y-6">
					<CollectionBook
						user="me"
						view={view === "checklist" ? "checklist" : "book"}
					/>
					<UserSearch basePath="/collection" />
				</div>
			) : (
				<>
					<PageHeader
						description="Look up any player's collection book."
						title="Collection"
					/>
					<div className="space-y-6">
						<UserSearch basePath="/collection" />
						<SignInRequired
							callbackURL="/collection"
							description="Sign in to fill your own collection book."
						/>
					</div>
				</>
			)}
		</PageContainer>
	);
}
