import { PetBook } from "@/components/pets/pet-book";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { petBookHref } from "@/config/collection-views";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata = pageMetadata({
	description: "Your pet book: every kind of pet, and the ones you have found.",
	noindex: true,
	path: petBookHref(),
	title: "Pet Book",
});

/** /collection/pets (#2592): the pet book of the viewer. */
export default async function OwnPetBookPage() {
	const me = await getMe();
	return (
		<PageContainer>
			{me ? (
				<PetBook user="me" />
			) : (
				<>
					<PageHeader
						description="Every kind of pet, and the ones you have found."
						title="Pet Book"
					/>
					<SignInRequired
						callbackURL={petBookHref()}
						description="Sign in to see your own pet book."
					/>
				</>
			)}
		</PageContainer>
	);
}
