"use client";

import type { ExpeditionsResponse } from "@hype/contracts/pets/expeditions-api";
import dynamic from "next/dynamic";

import { useMe } from "@/hooks/use-me";

import { usePetsShown } from "../use-pets-shown";
import { useExpeditions } from "./expeditions-api";

/* Most players have nobody out: the rows are a chunk of their own. */
const PetTripsList = dynamic(() =>
	import("./pet-trips-list").then((m) => m.PetTripsList)
);

interface PetTripsProps {
	className?: string;
	/** What the server read for the first paint. */
	initial?: ExpeditionsResponse;
	/** Only trips with a pet of this species. */
	species?: string;
}

function OwnTrips({ className, initial, species }: PetTripsProps) {
	const { data, refetch } = useExpeditions(initial);
	const trips = (data?.trips ?? []).filter(
		({ pets }) =>
			!species || pets.some(({ speciesName }) => speciesName === species)
	);
	return data && trips.length > 0 ? (
		<PetTripsList
			className={className}
			now={data.now}
			onBack={() => refetch()}
			trips={trips}
		/>
	) : null;
}

/**
 * The player's pets that are out or ready to collect (#6995), on the pages
 * where a player is anyway. Nothing when nobody is out.
 */
export function PetTrips(props: PetTripsProps) {
	const { data: me } = useMe();
	const shown = usePetsShown();
	return me && shown ? <OwnTrips {...props} /> : null;
}
