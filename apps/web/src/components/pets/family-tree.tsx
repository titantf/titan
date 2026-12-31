"use client";

import type {
	FamilyBranch,
	FamilyPet,
	PetFamilyResponse,
} from "@hype/contracts/pets/breeding-api";
import { useQuery } from "@tanstack/react-query";

import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { FamilyPetLink } from "./family-pet-link";
import { PETS_KEY } from "./pet-api";

const HEADING = "font-medium text-muted-foreground text-xs";

function Branch({ branch: { parents, pet } }: { branch: FamilyBranch }) {
	return (
		<li className="space-y-2">
			<FamilyPetLink pet={pet} />
			{parents.length > 0 ? (
				<div className="ml-4 space-y-1.5 border-l-2 pl-3">
					<h4 className={HEADING}>Its parents</h4>
					<Pets pets={parents} />
				</div>
			) : null}
		</li>
	);
}

function Pets({ className, pets }: { className?: string; pets: FamilyPet[] }) {
	return (
		<ul className={className ?? "space-y-2"}>
			{pets.map((pet) => (
				<li key={pet.serial}>
					<FamilyPetLink pet={pet} />
				</li>
			))}
		</ul>
	);
}

/** The parents, grandparents and young of a pet; nothing for one without. */
export function FamilyTreeView({ parents, young }: PetFamilyResponse) {
	if (parents.length === 0 && young.length === 0) {
		return null;
	}
	return (
		<section className="space-y-4">
			<h2 className="font-semibold text-lg">Family tree</h2>
			{parents.length > 0 ? (
				<div className="space-y-1.5">
					<h3 className={HEADING}>Parents</h3>
					<ul className="grid items-start gap-3 sm:grid-cols-2">
						{parents.map((branch) => (
							<Branch branch={branch} key={branch.pet.serial} />
						))}
					</ul>
				</div>
			) : null}
			{young.length > 0 ? (
				<div className="space-y-1.5">
					<h3 className={HEADING}>Young</h3>
					<Pets className="grid gap-2 sm:grid-cols-2" pets={young} />
				</div>
			) : null}
		</section>
	);
}

/** The family of the pet with this serial (#2017), for everyone who sees it. */
export function FamilyTree({ serial }: { serial: number }) {
	const family = useQuery({
		queryFn: () => api.get<PetFamilyResponse>(`/api/pets/family/${serial}`),
		queryKey: [...PETS_KEY, "family", serial],
	});
	if (family.data) {
		return <FamilyTreeView {...family.data} />;
	}
	return family.error ? (
		<QueryError
			error={family.error}
			onRetry={() => family.refetch()}
			title="Couldn't load its family"
		/>
	) : null;
}
