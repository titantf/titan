"use client";

// Where, how long and who (#3612). The chance and all a trip can bring stand
// over the button, so it asks nothing again.
import type { OwnPet, PetsResponse } from "@hype/contracts/pets/api";
import {
	EXPEDITION_HOURS,
	EXPEDITION_MAX_PETS,
	type ExpeditionHours,
	type ExpeditionPlaceKey,
	expeditionPlace,
	openPlaces,
} from "@hype/contracts/pets/expeditions";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { MapIcon } from "lucide-react";
import { useState } from "react";

import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { QueryError } from "@/components/site/query-state";
import { serverDate } from "@/lib/server-date";

import { useEveryOwnPet } from "../pet-api";
import {
	NoPetBox,
	type PetChoice,
	petChoices,
	pickedLine,
	togglePick,
} from "../pet-choice";
import {
	dayGaveEgg,
	hoursText,
	staysHome,
	tripFacts,
	tripPlan,
} from "./expedition-words";
import { useSendPets } from "./expeditions-api";
import { MapPicker } from "./map-picker";
import { TeamSlots } from "./team-slots";
import { TripOutlook } from "./trip-outlook";

function HoursPicker({
	hours,
	onPick,
}: {
	hours: ExpeditionHours;
	onPick: (hours: ExpeditionHours) => void;
}) {
	return (
		<div className="space-y-2">
			<p className="font-semibold">How long</p>
			<ToggleGroup
				aria-label="How long they are away"
				className="w-full"
				onValueChange={(value) => {
					const [picked] = value as string[];
					const next = EXPEDITION_HOURS.find((one) => String(one) === picked);
					if (next) {
						onPick(next);
					}
				}}
				spacing={1}
				value={[String(hours)]}
			>
				{EXPEDITION_HOURS.map((one) => (
					<ToggleGroupItem
						aria-label={hoursText(one)}
						className="h-10 flex-1 bg-tint font-semibold tabular-nums hover:bg-tint-strong aria-pressed:bg-brand aria-pressed:text-brand-foreground"
						key={one}
						value={String(one)}
					>
						{one} h
					</ToggleGroupItem>
				))}
			</ToggleGroup>
		</div>
	);
}

/** The team in the order it was picked; a pet that left the bag is not in it. */
const teamOf = (
	choices: readonly PetChoice[],
	ids: readonly string[]
): OwnPet[] =>
	ids.flatMap((id) => choices.find((one) => one.id === id)?.own ?? []);

function Form({
	eggFoundAt,
	note,
	petIds,
	pets,
}: {
	eggFoundAt: string | null;
	/** Which pets the list lacks. */
	note: string | null;
	/** The pets to start with; one that has to stay home is left out. */
	petIds: readonly string[];
	pets: PetsResponse;
}) {
	const [wanted, setWanted] = useState<ExpeditionPlaceKey | null>(null);
	const [hours, setHours] = useState<ExpeditionHours>(1);
	const now = serverDate();
	const choices = petChoices(pets).map((choice) => ({
		...choice,
		blocked: staysHome(choice.own, now),
	}));
	const [ids, setIds] = useState<string[]>(() =>
		petIds
			.filter((id) => choices.some((one) => one.id === id && !one.blocked))
			.slice(0, EXPEDITION_MAX_PETS)
	);
	const [picking, setPicking] = useState(false);
	const send = useSendPets(() => setIds([]));
	// The day can change while the page is open, and its maps with it.
	const open = openPlaces(now);
	const place =
		open.find(({ key }) => key === wanted) ??
		open[0] ??
		expeditionPlace("ctf_2fort");
	const team = teamOf(choices, ids);
	const noEgg = dayGaveEgg(eggFoundAt, now, hours);
	const plan = tripPlan(place, hours, team, noEgg);
	const hungry = team.some(({ food }) => food < plan.need);
	return (
		<section className="space-y-5 rounded-3xl bg-card p-3 sm:p-6">
			<h2 className="font-semibold text-xl">Send your pets out</h2>
			<MapPicker now={now} onPick={setWanted} picked={place.key} />
			<HoursPicker hours={hours} onPick={setHours} />
			<TeamSlots
				foods={pets.foods}
				need={plan.need}
				onPick={() => setPicking(true)}
				place={place}
				team={team}
			/>
			<TripOutlook place={place} plan={plan} />
			<div className="space-y-2">
				<Button
					busy={send.isPending}
					className="max-sm:w-full"
					disabled={team.length === 0 || hungry}
					onClick={() =>
						send.mutate({
							hours,
							petIds: team.map(({ id }) => id),
							place: place.key,
						})
					}
				>
					<MapIcon />
					Send to {place.name} for {hoursText(hours)}
				</Button>
				<p className="text-muted-foreground text-xs">
					While they are away you can't wear, trade, sell, breed or release
					them. No pet is ever lost.
				</p>
			</div>
			<ItemPickerDialog
				defaultSort="given"
				footer={pickedLine(team.length, EXPEDITION_MAX_PETS, note)}
				items={choices}
				loading={false}
				meta={({ own }) => tripFacts(own)}
				onOpenChange={setPicking}
				onToggle={({ id }) => setIds(togglePick(team, id, EXPEDITION_MAX_PETS))}
				open={picking}
				picked={team.map(({ id }) => id)}
				title="Pick up to three pets"
			/>
		</section>
	);
}

export function SendForm({
	eggFoundAt,
	petIds,
}: {
	/** When the last trip with an egg was back. */
	eggFoundAt: string | null;
	petIds: readonly string[];
}) {
	const pets = useEveryOwnPet();
	const choices = pets.data ? petChoices(pets.data) : [];
	// The pets to start with can be on a page that is still on its way.
	const waits =
		pets.loadingRest &&
		petIds.some((petId) => !choices.some(({ id }) => id === petId));
	if (!pets.data || waits) {
		return pets.error ? (
			<QueryError
				error={pets.error}
				onRetry={() => pets.refetch()}
				title="Couldn't load your pets"
			/>
		) : (
			<Skeleton className="h-96 w-full" />
		);
	}
	return choices.length > 0 ? (
		<Form
			eggFoundAt={eggFoundAt}
			note={pets.note}
			petIds={petIds}
			pets={pets.data}
		/>
	) : (
		<NoPetBox />
	);
}
