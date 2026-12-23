import { keys, useCommand, useGame } from "./queries";
import { pickFolder } from "./tauri";

/** Asks for the TF2 folder and saves it: the pages that need TF2 look again. */
export function useTf2Folder() {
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
			save.mutate({ patch: { tf2Path: path } });
		}
	};
	return { choose, saving: save.isPending };
}
