import type { StadiumDetail } from "@hype/contracts/pets/stadiums-api";
import type { Metadata } from "next";
import { cache } from "react";

import { StadiumView } from "@/components/pets/stadiums/stadium-view";
import { stadiumMode } from "@/components/pets/stadiums/stadium-words";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { orNotFound } from "@/lib/page-read";
import { pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ map: string }>;
}

/** Once for the page and its metadata. */
const load = cache((map: string) =>
	orNotFound(
		apiGetForPage<StadiumDetail>(
			`/api/pets/stadiums/${encodeURIComponent(decodeURIComponent(map))}`
		)
	)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { map, name } = await load((await params).map);
	return pageMetadata({
		description: `The pet stadium of ${name} on Titan: who holds it now, the pets that guard it, its last battles and everyone who held it before.`,
		path: `/pets/stadiums/${map}`,
		title: `${name} pet stadium`,
	});
}

export default async function PetStadiumPage({ params }: Props) {
	const stadium = await load((await params).map);
	return (
		<PageContainer>
			<BackLink href="/pets/stadiums">All stadiums</BackLink>
			<PageHeader
				description={stadiumMode(stadium.map)}
				title={`${stadium.name} stadium`}
			/>
			<StadiumView initial={stadium} />
		</PageContainer>
	);
}
