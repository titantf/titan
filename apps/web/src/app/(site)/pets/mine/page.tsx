import type { Metadata } from "next";

import { mineHref, parseMineFilters } from "@/components/pets/mine/mine-list";
import { MyPets } from "@/components/pets/mine/my-pets";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import type { PageSearchParams } from "@/lib/search-query";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

import { MY_PETS_ABOUT } from "./about";

export const metadata: Metadata = {
	...NOINDEX,
	description: MY_PETS_ABOUT,
	title: "My pets",
};

/** Every pet of the player who looks (#4585), a tab of the Petdex (#3608). */
export default async function MyPetsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [params, me] = await Promise.all([searchParams, getMe()]);
	const filters = parseMineFilters(params);
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader description={MY_PETS_ABOUT} title="My pets" />
			{me ? (
				<MyPets initialFilters={filters} />
			) : (
				<SignInRequired
					callbackURL={mineHref(filters)}
					description="Sign in to see your pets."
				/>
			)}
		</PageContainer>
	);
}
