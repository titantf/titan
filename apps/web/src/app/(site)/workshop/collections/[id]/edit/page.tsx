import type { CollectionDetail } from "@hype/contracts/workshop-social";
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { CollectionForm } from "@/components/workshop/collection-form";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export const metadata: Metadata = { title: "Edit collection" };

export default async function EditCollectionPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const path = `/workshop/collections/${id}`;
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired callbackURL={`${path}/edit`} />
			</PageContainer>
		);
	}
	const detail = await apiGetForPage<CollectionDetail>(
		`/api${path}`,
		undefined,
		{ callbackURL: `${path}/edit` }
	);
	// Only the owner edits: everyone else goes back to the collection.
	if (!detail.permissions.canEdit) {
		redirect(path as Route);
	}
	return (
		<PageContainer className="max-w-5xl">
			<BackLink className="mb-4" href={path as Route}>
				{detail.collection.title}
			</BackLink>
			<PageHeader
				description="Change the title, description, cover and who can find it. Reorder and remove items on the collection's page."
				title="Edit collection"
			/>
			<CollectionForm initial={detail} />
		</PageContainer>
	);
}
