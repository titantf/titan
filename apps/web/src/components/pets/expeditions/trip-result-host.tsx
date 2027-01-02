"use client";

import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { useHoldWindows } from "@/lib/hold-windows";

import { closeTripResult, useShownTrip } from "./trip-results";

const TripResultDialog = dynamic(
	() => import("./trip-result-dialog").then((m) => m.TripResultDialog),
	{ ssr: false }
);

/** The window with what the pets found, on every page (notify/signed-in-notices.tsx). */
export function TripResultHost() {
	const trip = useShownTrip();
	// Kept while the window closes.
	const [last, setLast] = useState<Expedition | null>(null);
	useEffect(() => {
		if (trip) {
			setLast(trip);
		}
	}, [trip]);
	// The window for new items waits: this one shows them already.
	useHoldWindows(trip !== null);
	const shown = trip ?? last;
	return shown ? (
		<TripResultDialog
			onOpenChange={(open) => {
				if (!open) {
					closeTripResult();
				}
			}}
			open={trip !== null}
			trip={shown}
		/>
	) : null;
}
