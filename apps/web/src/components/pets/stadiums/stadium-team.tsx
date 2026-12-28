"use client";

// The pets a player sends into a stadium (#3613): one to guard it, up to three
// to fight for it, in the order they were picked.
import { petPower } from "@hype/contracts/pets/battle";
import { STADIUM } from "@hype/contracts/pets/stadiums";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PawPrintIcon } from "lucide-react";
import { useState } from "react";

import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { QueryError } from "@/components/site/query-state";

import { useEveryOwnPet } from "../pet-api";
import {
	NoPetYet,
	type PetChoice,
	petChoices,
	pickedLine,
} from "../pet-choice";
import { cannotFight } from "./stadium-words";

const factsOf = ({ own }: PetChoice): string =>
	[own.name, `Strength ${petPower(own.stats)}`, `${Math.round(own.food)}% food`]
		.filter(Boolean)
		.join(", ");

export function StadiumTeam({
	busy,
	fight,
	onSend,
}: {
	busy: boolean;
	/** They fight for it; else one pet goes in. */
	fight: boolean;
	onSend: (petIds: string[], onDone: () => void) => void;
}) {
	const [ids, setIds] = useState<string[]>([]);
	const [picking, setPicking] = useState(false);
	const pets = useEveryOwnPet();
	if (!pets.data) {
		return pets.error ? (
			<QueryError
				error={pets.error}
				onRetry={() => pets.refetch()}
				title="Couldn't load your pets"
			/>
		) : (
			<Skeleton className="h-24 w-full" />
		);
	}
	const now = new Date();
	const choices = petChoices(pets.data).map((choice) => ({
		...choice,
		blocked: cannotFight(choice.own, now),
	}));
	if (choices.length === 0) {
		return <NoPetYet />;
	}
	const most = fight ? STADIUM.challengePets : 1;
	const team = ids.flatMap((id) => choices.find((one) => one.id === id) ?? []);
	const toggle = (id: string) =>
		setIds((before) => {
			if (before.includes(id)) {
				return before.filter((one) => one !== id);
			}
			return [...(most === 1 ? [] : before), id].slice(0, most);
		});
	return (
		<div className="space-y-3">
			{team.length > 0 ? (
				<ol
					aria-label={fight ? "They fight in this order" : "Your pet"}
					className="space-y-1 text-sm"
				>
					{team.map((choice) => (
						<li key={choice.id}>
							<span className="font-semibold">{choice.own.speciesName}</span>{" "}
							<span className="text-muted-foreground">{factsOf(choice)}</span>
						</li>
					))}
				</ol>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button
					className="max-sm:w-full"
					onClick={() => setPicking(true)}
					variant="outline"
				>
					<PawPrintIcon />
					{fight ? `Pick up to ${most} pets` : "Pick a pet"}
				</Button>
				<Button
					busy={busy}
					className="max-sm:w-full"
					disabled={team.length === 0}
					onClick={() =>
						onSend(
							team.map(({ id }) => id),
							() => setIds([])
						)
					}
				>
					{fight ? "Challenge" : "Put it in"}
				</Button>
			</div>
			<ItemPickerDialog
				defaultSort="given"
				footer={pickedLine(team.length, most, pets.note)}
				items={choices}
				loading={false}
				meta={factsOf}
				onOpenChange={setPicking}
				onToggle={({ id }) => toggle(id)}
				open={picking}
				picked={team.map(({ id }) => id)}
				title={fight ? "Pick the pets that fight" : "Pick the pet that guards"}
			/>
		</div>
	);
}
