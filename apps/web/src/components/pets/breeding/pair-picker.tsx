"use client";

// pet + partner = ? (#2890): two pets, what their young can be, and the price
// (#2017). Everything the player agrees to stands over the button, so it asks
// nothing again.
import type { OwnPet, PetsResponse } from "@hype/contracts/pets/api";
import type { PetPartner } from "@hype/contracts/pets/breeding-api";
import { petGenderText } from "@hype/contracts/pets/gender";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { HeartIcon } from "lucide-react";
import { useState } from "react";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { QueryError } from "@/components/site/query-state";
import { formatCreditsFull } from "@/lib/format";

import { useOwnPets } from "../pet-api";
import {
	choiceOf,
	NoPetYet,
	nameOf,
	type PetChoice,
	petChoices,
} from "../pet-choice";
import { useBreedingOdds, useBreedPets, usePetPartners } from "./breeding-api";
import { BreedingOdds, BreedingTerms } from "./breeding-odds";
import { blockedBy, ownReason } from "./breeding-words";
import { PairSum } from "./pair-sum";
import { ParentSlot } from "./parent-slot";
import { YoungPlace } from "./young-place";

type Place = "first" | "partner";

const factsOf = ({ own }: PetChoice): string =>
	[own.name, petGenderText(own.gender), `Level ${own.level}`]
		.filter(Boolean)
		.join(", ");

/** Every pet of the player, with why it can't breed now. */
const firstChoices = (pets: PetsResponse): PetChoice[] => {
	const now = new Date();
	return petChoices(pets).map((choice) => ({
		...choice,
		blocked: blockedBy(ownReason(choice.own, now), choice.own),
	}));
};

const partnerChoices = (partners: readonly PetPartner[]): PetChoice[] =>
	partners.map(({ pet, reason }) => ({
		...choiceOf(pet),
		blocked: blockedBy(reason, pet),
	}));

/** What the young of these two can be, the price, and the button that pays. */
function Litter({
	odds,
	parents,
	ready,
}: {
	odds: ReturnType<typeof useBreedingOdds>;
	parents: readonly [OwnPet, OwnPet];
	/** Both pets can breed now. */
	ready: boolean;
}) {
	const breed = useBreedPets();
	const refresh = useInvalidateInventory();
	if (!odds.data) {
		return odds.error ? (
			<QueryError
				error={odds.error}
				onRetry={() => odds.refetch()}
				title="Couldn't load the odds"
			/>
		) : (
			<Skeleton className="h-48 w-full" />
		);
	}
	const { price } = odds.data;
	return (
		<div className="space-y-3">
			<BreedingOdds odds={odds.data} />
			<BreedingTerms names={parents.map(nameOf)} odds={odds.data} />
			<Button
				busy={breed.isPending || breed.isSuccess}
				className="max-sm:w-full"
				disabled={!ready}
				onClick={() =>
					breed.mutate(
						{ petIds: parents.map(({ id }) => id), price },
						{ onError: refresh }
					)
				}
			>
				<HeartIcon />
				Breed for {formatCreditsFull(price)}
			</Button>
		</div>
	);
}

/** The list to pick one of the two from. */
function PairDialog({
	items,
	onClose,
	onPick,
	picked,
	picking,
	some,
}: {
	items: PetChoice[] | undefined;
	onClose: () => void;
	onPick: (id: string) => void;
	picked: string | null;
	picking: Place | null;
	/** The list is not all the pets the player has. */
	some: boolean;
}) {
	return (
		<ItemPickerDialog
			defaultSort="given"
			footer={
				some
					? "These are your highest level pets. For another one, open that pet and press Breed."
					: null
			}
			items={items}
			loading={!items}
			meta={factsOf}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			onToggle={({ id }) => onPick(id)}
			open={picking !== null}
			picked={picked ? [picked] : []}
			single
			title={picking === "partner" ? "Pick a partner" : "Pick a pet"}
		/>
	);
}

const petIn = ({ pets, worn }: PetsResponse, id: string | null) =>
	[...pets, ...(worn ? [worn] : [])].find((pet) => pet.id === id) ?? null;

/**
 * The two picked pets. Either place can be filled first: the one that is there
 * leads, and the server says which pets of the other gender can join it.
 */
function usePair(petId: string | null, pets: PetsResponse) {
	const [ids, setIds] = useState<Record<Place, string | null>>({
		first: petId,
		partner: null,
	});
	const leadPlace: Place = ids.first || !ids.partner ? "first" : "partner";
	const answer = usePetPartners(ids[leadPlace]);
	const { data } = answer;
	const pairOf = (place: Place) => {
		if (!data) {
			// Known from the list already, so the picture does not blink.
			return { own: petIn(pets, ids[place]), reason: null };
		}
		if (place === leadPlace) {
			return { own: data.pet, reason: data.reason };
		}
		const joined = data.partners.find(({ pet }) => pet.id === ids[place]);
		return { own: joined?.pet ?? null, reason: joined?.reason ?? null };
	};
	/** Does this place choose from all pets, or from those that fit the other? */
	const fromAll = (place: Place) => place === leadPlace;
	return {
		answer,
		choices: (place: Place): PetChoice[] | undefined =>
			fromAll(place)
				? firstChoices(pets)
				: data && partnerChoices(data.partners),
		first: pairOf("first"),
		fromAll,
		ids,
		partner: pairOf("partner"),
		/** How many pets could join the one that leads; null until it is known. */
		partners: data ? data.partners.length : null,
		pick: (place: Place, id: string) =>
			setIds((before) => ({ ...before, [place]: id })),
	};
}

/** What to do next, while there is no pair. */
function nextStep(lead: OwnPet | null, partners: number | null): string {
	if (!lead) {
		return "Pick one female and one male. Both must be grown, fed and rested.";
	}
	const other = lead.gender === "female" ? "male" : "female";
	return partners === 0
		? `You have no ${other} pet yet. A pair is one female and one male.`
		: `Now pick a ${other} pet that is not family of ${nameOf(lead)}.`;
}

function Pair({ petId, pets }: { petId: string | null; pets: PetsResponse }) {
	const pair = usePair(petId, pets);
	const { answer, ids } = pair;
	const first = pair.first.own;
	const partner = pair.partner.own;
	const [picking, setPicking] = useState<Place | null>(null);
	const odds = useBreedingOdds(
		partner ? (first?.id ?? null) : null,
		first ? (partner?.id ?? null) : null
	);
	const slotOf = (place: Place) => {
		// Nobody can join the other pet: this place opens no empty list.
		const nobody = !pair.fromAll(place) && pair.partners === 0;
		return (
			<ParentSlot
				{...pair[place]}
				foods={pets.foods}
				loading={ids[place] !== null && !pair[place].own && answer.isPending}
				onPick={nobody ? undefined : () => setPicking(place)}
				place={place}
			/>
		);
	};
	return (
		<section className="space-y-5 rounded-3xl bg-card p-3 sm:p-6">
			<PairSum
				first={slotOf("first")}
				partner={slotOf("partner")}
				young={<YoungPlace species={odds.data?.species} />}
			/>
			{answer.error ? (
				<QueryError
					error={answer.error}
					onRetry={() => answer.refetch()}
					title="Couldn't load this pet"
				/>
			) : null}
			{first && partner ? (
				<Litter
					key={`${first.id}-${partner.id}`}
					odds={odds}
					parents={[first, partner]}
					ready={
						answer.isSuccess &&
						pair.first.reason === null &&
						pair.partner.reason === null
					}
				/>
			) : (
				<p
					className="text-balance text-center text-muted-foreground text-sm"
					role="status"
				>
					{nextStep(first ?? partner, pair.partners)}
				</p>
			)}
			<PairDialog
				items={picking ? pair.choices(picking) : []}
				onClose={() => setPicking(null)}
				onPick={(id) => {
					if (picking) {
						pair.pick(picking, id);
					}
					setPicking(null);
				}}
				picked={picking ? ids[picking] : null}
				picking={picking}
				some={picking !== null && pair.fromAll(picking) && pets.pages > 1}
			/>
		</section>
	);
}

/** Choose a pair, from the pet the player came from when there is one. */
export function PairPicker({ petId }: { petId: string | null }) {
	const pets = useOwnPets();
	if (pets.data) {
		return pets.data.total === 0 ? (
			<NoPetYet />
		) : (
			<Pair petId={petId} pets={pets.data} />
		);
	}
	return pets.error ? (
		<QueryError
			error={pets.error}
			onRetry={() => pets.refetch()}
			title="Couldn't load your pets"
		/>
	) : (
		<Skeleton className="h-64 w-full" />
	);
}
