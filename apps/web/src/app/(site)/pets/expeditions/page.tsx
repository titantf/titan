import type { ExpeditionsResponse } from "@hype/contracts/pets/expeditions-api";
import type { Metadata } from "next";

import { ExpeditionsView } from "@/components/pets/expeditions/expeditions-view";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

const DESCRIPTION =
	"Send your pets out to a map. They come home with credits, XP and sometimes an egg.";

export const metadata: Metadata = {
	...pageMetadata({
		description: DESCRIPTION,
		path: "/pets/expeditions",
		title: "Pet expeditions",
	}),
	...NOINDEX,
};

const PET_ID = /^[0-9a-f]{24}$/i;

/** Pet expeditions (#3612). `?pet=<id>` starts with that pet picked. */
export default async function PetExpeditionsPage({
	searchParams,
}: {
	searchParams: Promise<{ pet?: string | string[] }>;
}) {
	const [{ pet }, me] = await Promise.all([searchParams, getMe()]);
	const petId = typeof pet === "string" && PET_ID.test(pet) ? pet : null;
	const header = (
		<PageHeader description={DESCRIPTION} title="Pet expeditions" />
	);
	if (!me) {
		return (
			<PageContainer>
				{header}
				<SignInRequired
					callbackURL={
						petId ? `/pets/expeditions?pet=${petId}` : "/pets/expeditions"
					}
					description="Sign in to send your pets out."
				/>
			</PageContainer>
		);
	}
	// A failure leaves it to the client, which offers to try again.
	const initial = await apiGet<ExpeditionsResponse>(
		"/api/pets/expeditions"
	).catch(() => undefined);
	return (
		<PageContainer>
			{header}
			<ExpeditionsView initial={initial} key={petId ?? "pick"} petId={petId} />
		</PageContainer>
	);
}
