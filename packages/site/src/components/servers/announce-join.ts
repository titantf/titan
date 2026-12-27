import { isPhone } from "@/lib/phone";
import { toast } from "@/lib/toast";

/**
 * What every press that joins a server says. On a computer Steam opens the
 * game. A phone or a tablet cannot start it: the link stays shut there and the
 * player hears where to join from. True when the game can open.
 */
export function announceJoin(event?: { preventDefault: () => void }): boolean {
	if (isPhone(navigator)) {
		event?.preventDefault();
		toast.info("Join from your computer", {
			description:
				"Team Fortress 2 does not run on a phone or tablet. Open titan.tf on your computer and join there.",
		});
		return false;
	}
	toast.success("Joining..", {
		description:
			"Steam opens Team Fortress 2 now. No game yet? It is free on Steam.",
	});
	return true;
}
