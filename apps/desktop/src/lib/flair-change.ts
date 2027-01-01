// Saving "Show other players' flair" on the player's account (#6400); the rest
// of that choice is in account-flair.ts.
import {
	mutationOptions,
	type QueryClient,
	type QueryKey,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { followOthersFlair, setOthersFlair } from "./others-flair";
import { errorMessage } from "./tauri";

const CHANGE = ["others-flair-change"];
/** What an older save answered while a newer one waits; not shown. */
let early: boolean | null | undefined;

/**
 * Saves a choice. Quick clicks save one after the other, and only the last one
 * says what shows: an older answer would flip the switch back.
 */
export const flairChange = (
	client: QueryClient,
	queryKey: QueryKey,
	save: (next: boolean) => Promise<boolean | null>
) => {
	const isLast = () => client.isMutating({ mutationKey: CHANGE }) === 1;
	return mutationOptions({
		mutationFn: save,
		mutationKey: CHANGE,
		onError: (error: unknown, next: boolean) => {
			if (!isLast()) {
				return;
			}
			if (early !== undefined) {
				client.setQueryData(queryKey, early);
				early = undefined;
			}
			const last = client.getQueryData<boolean | null>(queryKey);
			setOthersFlair(last === undefined ? !next : (last ?? true));
			toast.error(errorMessage(error));
		},
		// An older answer on its way would put the old choice back.
		onMutate: () => client.cancelQueries({ queryKey }),
		onSuccess: (saved: boolean | null) => {
			if (!isLast()) {
				early = saved;
				return;
			}
			early = undefined;
			client.setQueryData(queryKey, saved);
			followOthersFlair(saved ?? true);
		},
		scope: { id: "others-flair" },
	});
};
