import type { ExpeditionsResponse } from "@hype/contracts/pets/expeditions-api";

import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

import { PetTrips } from "./pet-trips";

/** `PetTrips` in the first HTML of a page, so the page does not jump. */
export async function PetTripsNow({ className }: { className?: string }) {
	const initial = (await getMe())
		? await apiGet<ExpeditionsResponse>("/api/pets/expeditions").catch(
				() => undefined
			)
		: undefined;
	return <PetTrips className={className} initial={initial} />;
}
