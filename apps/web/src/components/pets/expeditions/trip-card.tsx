"use client";

import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import { expeditionPlace } from "@hype/contracts/pets/expeditions";
import type {
	Expedition,
	ExpeditionResult,
} from "@hype/contracts/pets/expeditions-api";
import { petPicture } from "@hype/contracts/pets/picture";
import { Button } from "@hype/ui/components/button";
import { HouseIcon, PackageOpenIcon } from "lucide-react";
import { useState } from "react";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { ItemTile } from "@/components/items/item-tile";
import { TimeLeft } from "@/components/supply/time-left";
import { formatCreditsFull } from "@/lib/format";

import { PetPortrait } from "../pet-portrait";
import { hoursText } from "./expedition-words";
import { useCallBackTrip, useCollectTrip } from "./expeditions-api";

const nameOf = (pet: FamilyPet): string => pet.name || pet.speciesName;

function Travellers({ pets }: { pets: readonly FamilyPet[] }) {
	return (
		<ul className="flex flex-wrap gap-3">
			{pets.map((pet) => (
				<li className="w-20 text-center text-xs" key={pet.serial}>
					<PetPortrait
						className="w-full rounded-xl bg-tint p-1.5"
						item={{ image: petPicture({ name: pet.speciesName }), name: "" }}
						pet={pet}
					/>
					<span className="break-words">{nameOf(pet)}</span>
				</li>
			))}
		</ul>
	);
}

/** What the pets found, and what happened on the way. */
export function TripResult({ result }: { result: ExpeditionResult }) {
	const { credits, items, log, xp } = result;
	return (
		<div className="space-y-3 text-sm">
			<ul aria-label="What they found" className="flex flex-wrap gap-2">
				<li className="rounded-lg bg-tint px-2.5 py-1.5 font-semibold tabular-nums">
					{formatCreditsFull(credits)}
				</li>
				<li className="rounded-lg bg-tint px-2.5 py-1.5 font-semibold tabular-nums">
					{xp} XP for each pet
				</li>
				{items.map(({ count, item }) => (
					<li
						className="flex items-center gap-2 rounded-lg bg-tint py-1 pr-2.5 pl-1 font-semibold"
						key={item.itemId}
					>
						<ItemTile beside="name" item={item} size={32} tooltip={false} />
						{count > 1 ? `${count} ${item.name}` : item.name}
					</li>
				))}
			</ul>
			<ol
				aria-label="Travel log"
				className="space-y-1 border-border border-l-2 pl-3 text-muted-foreground"
			>
				{log.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ol>
		</div>
	);
}

/** Home early costs the food and the finds, so the button asks once more. */
function CallBack({ tripId }: { tripId: string }) {
	const [asked, setAsked] = useState(false);
	const back = useCallBackTrip();
	const refresh = useInvalidateInventory();
	if (!asked) {
		return (
			<Button onClick={() => setAsked(true)} size="sm" variant="outline">
				<HouseIcon />
				Call them back
			</Button>
		);
	}
	return (
		<div className="space-y-2 rounded-xl bg-tint p-3 text-sm">
			<p>They come home now, without anything. The food they ate is gone.</p>
			<div className="flex flex-wrap gap-2">
				<Button
					busy={back.isPending}
					onClick={() => back.mutate({ tripId }, { onError: refresh })}
					size="sm"
					variant="destructive"
				>
					Call them back
				</Button>
				<Button onClick={() => setAsked(false)} size="sm" variant="outline">
					Let them go on
				</Button>
			</div>
		</div>
	);
}

/** A trip that is out, or back and waiting for its owner. */
export function TripCard({
	now,
	onBack,
	trip,
}: {
	/** `now` of the answer the trip came with. */
	now: string;
	/** The time is over: ask the server what they found. */
	onBack: () => void;
	trip: Expedition;
}) {
	const collect = useCollectTrip();
	const refresh = useInvalidateInventory();
	const { name } = expeditionPlace(trip.place);
	const { result } = trip;
	return (
		<section className="space-y-4 rounded-3xl bg-card p-3 sm:p-6">
			<div className="space-y-1">
				<h2 className="font-semibold text-xl">
					{result ? `Back from ${name}` : `On the way: ${name}`}
				</h2>
				<p className="text-muted-foreground text-sm">
					{result ? (
						`${result.success ? "It went well" : "It did not go well"}. The chance was ${trip.chancePct}%.`
					) : (
						<>
							<TimeLeft onDone={onBack} serverNow={now} to={trip.returnsAt} />{" "}
							left of {hoursText(trip.hours)}, {trip.chancePct}% chance
						</>
					)}
				</p>
			</div>
			<Travellers pets={trip.pets} />
			{result ? (
				<>
					<TripResult result={result} />
					<Button
						busy={collect.isPending || collect.isSuccess}
						className="max-sm:w-full"
						onClick={() =>
							collect.mutate({ tripId: trip.id }, { onError: refresh })
						}
					>
						<PackageOpenIcon />
						Collect
					</Button>
				</>
			) : (
				<CallBack tripId={trip.id} />
			)}
		</section>
	);
}

/** One of the last trips, folded up. */
export function PastTrip({ trip }: { trip: Expedition }) {
	return trip.result ? (
		<details className="rounded-xl bg-card p-3 text-sm">
			<summary className="cursor-pointer font-medium">
				{expeditionPlace(trip.place).name}, {hoursText(trip.hours)}:{" "}
				{formatCreditsFull(trip.result.credits)}
			</summary>
			<div className="pt-3">
				<TripResult result={trip.result} />
			</div>
		</details>
	) : null;
}
