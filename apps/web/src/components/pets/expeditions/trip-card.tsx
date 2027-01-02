"use client";

import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import {
	expeditionPlace,
	expeditionPlayMax,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import type {
	Expedition,
	ExpeditionResult,
} from "@hype/contracts/pets/expeditions-api";
import { petPicture } from "@hype/contracts/pets/picture";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { ChevronDownIcon, HouseIcon, PackageOpenIcon } from "lucide-react";
import { useState } from "react";

import { ItemTile } from "@/components/items/item-tile";
import { MapPicture } from "@/components/servers/map-picture";
import { durationLabel } from "@/components/supply/format";
import { useServerNow } from "@/components/supply/hooks";
import { TimeLeft } from "@/components/supply/time-left";
import { formatCreditsFull } from "@/lib/format";

import { PetPortrait } from "../pet-portrait";
import { hoursText } from "./expedition-words";
import { useCallBackTrip, useCollectTrip } from "./expeditions-api";
import { PlaceJoin } from "./place-join";

const nameOf = (pet: FamilyPet): string => pet.name || pet.speciesName;

/** The pets, on the picture of the map they are on. */
function Travellers({ pets }: { pets: readonly FamilyPet[] }) {
	return (
		<ul className="absolute inset-x-0 bottom-0 flex gap-2 p-3 sm:px-6">
			{pets.map((pet) => (
				<li
					className="w-20 rounded-xl bg-card/90 p-1 text-center font-medium text-xs sm:w-24"
					key={pet.serial}
				>
					<PetPortrait
						className="w-full"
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
					onClick={() => back.mutate({ tripId })}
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

/** What happened so far, the newest first. */
function TripEvents({ now, trip }: { now: number; trip: Expedition }) {
	return trip.events.length > 0 ? (
		<ol
			aria-label="On the way"
			className="space-y-1.5 border-border border-l-2 pl-3 text-sm"
		>
			{trip.events.toReversed().map(({ at, text }) => (
				<li key={at}>
					{text}{" "}
					<time
						className="whitespace-nowrap text-muted-foreground text-xs tabular-nums"
						dateTime={at}
					>
						{durationLabel(now - Date.parse(at))} ago
					</time>
				</li>
			))}
		</ol>
	) : null;
}

/** How play on the map helps, and where to. */
function PlayAlong({ trip }: { trip: Expedition }) {
	const place = expeditionPlace(trip.place);
	const most = expeditionPlayMax(trip.hours);
	const { playedMinutes } = trip;
	return (
		<div className="space-y-2 rounded-xl bg-tint p-3 text-sm">
			<p>
				{playedMinutes >= most
					? `You played ${most} minutes on ${place.name}. That is the most that counts for this trip.`
					: `Play on ${place.name} on a Titan server: each minute brings them home a minute sooner. ${playedMinutes} of ${most} minutes so far.`}
			</p>
			{playedMinutes < most ? <PlaceJoin place={place} /> : null}
		</div>
	);
}

/** Out: how far they are, what they met, and what their owner can do. */
function OnTheWay({
	now,
	onBack,
	trip,
}: {
	now: string;
	onBack: () => void;
	trip: Expedition;
}) {
	const clock = useServerNow(now, 10_000);
	const left = Date.parse(trip.leftAt);
	const part = (clock - left) / (Date.parse(trip.returnsAt) - left);
	return (
		<>
			<div className="space-y-2">
				<p className="text-muted-foreground text-sm">
					<TimeLeft
						className="font-semibold text-foreground text-lg"
						onDone={onBack}
						serverNow={now}
						to={trip.returnsAt}
					/>{" "}
					left of {hoursText(trip.hours)}, {trip.chancePct}% chance
				</p>
				<Progress
					aria-label="How much of the trip is over"
					value={Math.round(100 * Math.min(1, Math.max(0, part)))}
				/>
			</div>
			<TripEvents now={clock} trip={trip} />
			<PlayAlong trip={trip} />
			<CallBack tripId={trip.id} />
		</>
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
	const place = expeditionPlace(trip.place);
	return (
		<section className="overflow-hidden rounded-3xl bg-card">
			<div className="relative">
				<MapPicture
					className="aspect-video max-h-80 w-full"
					map={placeMap(place)}
					px={1200}
				/>
				<Travellers pets={trip.pets} />
			</div>
			<div className="space-y-4 p-3 sm:p-6">
				<h2 className="font-semibold text-xl">
					{trip.result
						? `Back from ${place.name}`
						: `On the way: ${place.name}`}
				</h2>
				{trip.result ? (
					<>
						<p className="text-muted-foreground text-sm">
							Your pets are home. Collect to see what they found.
						</p>
						<Button
							busy={collect.isPending || collect.isSuccess}
							className="max-sm:w-full"
							onClick={() => collect.mutate({ tripId: trip.id })}
						>
							<PackageOpenIcon />
							Collect
						</Button>
					</>
				) : (
					<OnTheWay now={now} onBack={onBack} trip={trip} />
				)}
			</div>
		</section>
	);
}

/** One of the last trips, folded up. */
export function PastTrip({ trip }: { trip: Expedition }) {
	const place = expeditionPlace(trip.place);
	return trip.result ? (
		<details className="group rounded-xl bg-card p-3 text-sm">
			<summary className="flex cursor-pointer items-center gap-3 font-medium">
				<MapPicture
					className="aspect-video w-20 shrink-0 rounded-lg"
					map={placeMap(place)}
					px={80}
				/>
				<span className="min-w-0">
					{place.name}, {hoursText(trip.hours)}:{" "}
					{formatCreditsFull(trip.result.credits)}
				</span>
				<ChevronDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div className="pt-3">
				<TripResult result={trip.result} />
			</div>
		</details>
	) : null;
}
