import { useQueryClient } from "@tanstack/react-query";

import { keys, useCommand, useGame } from "./queries";
import { pickFolder } from "./tauri";

/**
 * Asks for the TF2 folder and saves it: the pages that need TF2 look again.
 * `onSaved` is for a list they don't share.
 */
export function useTf2Folder(onSaved?: () => unknown) {
	const client = useQueryClient();
	const game = useGame();
	const save = useCommand("update_settings", [
		keys.settings,
		keys.game,
		keys.content,
		keys.custom,
	]);
	const choose = async () => {
		const path = await pickFolder(
			"Select your Team Fortress 2 folder",
			game.data?.pickFrom
		);
		if (path) {
			save.mutate(
				{ patch: { tf2Path: path } },
				{ onSuccess: () => onSaved?.() }
			);
		}
	};
	/** For a TF2 installed or plugged in just now: the lists come with it. */
	const lookAgain = async () => {
		const { data } = await game.refetch();
		if (data?.install) {
			await Promise.all(
				[keys.content, keys.custom].map((queryKey) =>
					client.invalidateQueries({ queryKey })
				)
			);
		}
	};
	return { choose, lookAgain, saving: save.isPending };
}
