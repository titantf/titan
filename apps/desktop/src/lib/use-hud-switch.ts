import { hudIsOn } from "./huds";
import { keys, useCommand } from "./queries";

/**
 * Turns on a HUD of tf/custom and says which ones made room for it. Said here
 * and not in `mutate`: the row that asked is gone once the list is read again.
 */
export const useHudSwitch = (name: string) =>
	useCommand("use_hud", [keys.custom, keys.content], {
		success: (others) => hudIsOn(name, others),
	});
