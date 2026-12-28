import { petSpeciesBySlug } from "@hype/contracts/pets/dex";
import { PETDEX_PATH, petPagePath } from "@hype/contracts/pets/picture";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { loadDexSpecies } from "@/components/pets/petdex/dex-cards";
import { SpeciesView } from "@/components/pets/petdex/species-view";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ name: string }>;
}

async function speciesOf(params: Props["params"]) {
	const species = petSpeciesBySlug((await params).name);
	if (!species) {
		notFound();
	}
	return species;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const species = await speciesOf(params);
	const { name } = species;
	return pageMetadata({
		description: `${name}, a pet on titan.tf: see it in 3D, which eggs it hatches from and the chance, how many there are and what it costs on the market.`,
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		path: petPagePath(species),
		title: `${name} · Petdex`,
	});
}

/** One species of the Petdex (#3608): `/pets/balloonicorn`. */
export default async function PetSpeciesPage({ params }: Props) {
	const species = await speciesOf(params);
	const numbers = await loadDexSpecies(species);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Petdex", path: PETDEX_PATH },
					{ name: species.name, path: petPagePath(species) },
				])}
			/>
			<SpeciesView numbers={numbers} species={species} />
		</PageContainer>
	);
}
