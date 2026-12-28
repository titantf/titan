import type { PetBookResponse } from "@hype/contracts/pets/api";
import { PETDEX_PATH } from "@hype/contracts/pets/picture";
import type { Metadata } from "next";

import { loadDexCards } from "@/components/pets/petdex/dex-cards";
import { dexHref, parseDexFilters } from "@/components/pets/petdex/dex-list";
import { Petdex } from "@/components/pets/petdex/petdex";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

import { PETDEX_ABOUT } from "./about";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

const SEO = {
	description:
		"The Petdex: every titan.tf pet with its skins and colours, the eggs it hatches from, the chance to get it and how many there are.",
	path: PETDEX_PATH,
	title: "Petdex",
};

/** Search engines keep the plain list, not each filter of it. */
export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const href = dexHref(parseDexFilters(await searchParams));
	return pageMetadata({ ...SEO, noindex: href !== PETDEX_PATH });
}

/** Every species once, the newest on top (#3608). */
export default async function PetdexPage({ searchParams }: Props) {
	const [params, cards, me] = await Promise.all([
		searchParams,
		loadDexCards(),
		getMe(),
	]);
	// A failure leaves it to the client, which offers to try again.
	const book = me
		? await apiGet<PetBookResponse>("/api/pets/book/me").catch(() => undefined)
		: undefined;
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd data={breadcrumbList([{ name: "Petdex", path: PETDEX_PATH }])} />
			<PageHeader description={PETDEX_ABOUT} title="Petdex" />
			<Petdex
				book={book}
				cards={cards}
				initialFilters={parseDexFilters(params)}
				signedIn={Boolean(me)}
			/>
		</PageContainer>
	);
}
