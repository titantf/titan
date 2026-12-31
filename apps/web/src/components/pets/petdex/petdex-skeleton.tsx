import { Shelf } from "@/components/market/browse/shelf";
import { SampleSkeleton } from "@/components/site/skullet";

import { SPECIES_GRID, SpeciesCard } from "./species-card";

/** Layout samples, which never show. */
const SAMPLES = [
	"Seal",
	"Balloonicorn",
	"Frog",
	"Merasmus",
	"Casual Badge",
	"Owl",
].map((name, index) => ({ id: index + 1, name }));

/** The Petdex while it loads: the new pets and the first cards. */
export function PetdexSkeleton() {
	return (
		<SampleSkeleton id="petdex" label="Loading the Petdex" wholePage>
			<div className="space-y-6">
				<Shelf id="new-pets-loading" title="New pets">
					{SAMPLES.map(({ id, name }) => (
						<li className="flex w-36 shrink-0 snap-start sm:w-40" key={id}>
							<SpeciesCard id={id} name={name}>
								Added 23 Dec 2026
							</SpeciesCard>
						</li>
					))}
				</Shelf>
				<ul className={SPECIES_GRID}>
					{SAMPLES.map(({ id, name }) => (
						<li className="flex" key={id}>
							<SpeciesCard id={id} name={name}>
								12 exist
							</SpeciesCard>
						</li>
					))}
				</ul>
			</div>
		</SampleSkeleton>
	);
}
