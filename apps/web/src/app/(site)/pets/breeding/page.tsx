import type { PetBreedingResponse } from "@hype/contracts/pets/breeding-api";
import type { Metadata } from "next";

import { BreedingView } from "@/components/pets/breeding/breeding-view";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

const DESCRIPTION =
	"Two of your pets have an egg. What comes out takes after its parents.";

export const metadata: Metadata = {
	...pageMetadata({
		description: DESCRIPTION,
		path: "/pets/breeding",
		title: "Pet breeding",
	}),
	...NOINDEX,
};

const PET_ID = /^[0-9a-f]{24}$/i;

/**
 * Breeding two pets (#2017), a tab of the Petdex (#3608). `?pet=<id>` starts
 * with that pet.
 */
export default async function PetBreedingPage({
	searchParams,
}: {
	searchParams: Promise<{ pet?: string | string[] }>;
}) {
	const [{ pet }, me] = await Promise.all([searchParams, getMe()]);
	const petId = typeof pet === "string" && PET_ID.test(pet) ? pet : null;
	const header = <PageHeader description={DESCRIPTION} title="Pet breeding" />;
	if (!me) {
		return (
			<PageContainer>
				{header}
				<SignInRequired
					callbackURL={petId ? `/pets/breeding?pet=${petId}` : "/pets/breeding"}
					description="Sign in to breed your pets."
				/>
			</PageContainer>
		);
	}
	// A failure leaves it to the client, which offers to try again.
	const initial = await apiGet<PetBreedingResponse>("/api/pets/breeding").catch(
		() => undefined
	);
	return (
		<PageContainer>
			{header}
			<BreedingView initial={initial} key={petId ?? "pick"} petId={petId} />
		</PageContainer>
	);
}
