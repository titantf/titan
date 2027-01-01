// "Show other players' flair" follows the player's titan.tf account (#668), so
// it is one choice for the website and the launcher. others-flair.ts has this
// window's copy: right before the first paint, and all there is signed out.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import { flairChange } from "./flair-change";
import { flairOf, meetFlair } from "./flair-choice";
import { keys } from "./keys";
import {
	flairPickedHere,
	followOthersFlair,
	setOthersFlair,
} from "./others-flair";
import { readPlayerSettings, savePlayerSettings } from "./player-settings";
import { useAccount } from "./queries";

const FRESH_MS = 60_000;

const saveFlair = async (othersFlair: boolean) =>
	flairOf(await savePlayerSettings({ othersFlair }));

function useFlairAccount() {
	const account = useAccount().data?.user.id;
	return { account, queryKey: [...keys.othersFlair, account] };
}

/** Mount once at the app root: the account's choice shows here. */
export function useAccountFlair() {
	const client = useQueryClient();
	const { account, queryKey } = useFlairAccount();
	const { data } = useQuery({
		enabled: account !== undefined,
		queryFn: async () => flairOf(await readPlayerSettings()),
		queryKey,
		retry: false,
		staleTime: FRESH_MS,
	});

	useEffect(() => {
		if (account === undefined || data === undefined) {
			return;
		}
		if (meetFlair(data, flairPickedHere()) === "follow") {
			followOthersFlair(data ?? true);
			return;
		}
		// Not saved: it still counts here, and goes along at the next start.
		savePlayerSettings({ othersFlair: false })
			.then((answer) =>
				client.setQueryData([...keys.othersFlair, account], flairOf(answer))
			)
			.catch(() => undefined);
	}, [account, client, data]);

	// Back from the website: Rust reads its settings again then too.
	useEffect(() => {
		const onFocus = () => {
			client
				.refetchQueries({
					queryKey: keys.othersFlair,
					stale: true,
					type: "active",
				})
				.catch(() => undefined);
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [client]);
}

/** Changes the choice: shown at once, then saved on the account of a signed-in player. */
export function useChooseFlair() {
	const client = useQueryClient();
	const { account, queryKey } = useFlairAccount();
	const { mutate } = useMutation(flairChange(client, queryKey, saveFlair));
	return useCallback(
		(next: boolean) => {
			setOthersFlair(next);
			if (account !== undefined) {
				mutate(next);
			}
		},
		[account, mutate]
	);
}
