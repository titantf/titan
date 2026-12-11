import { isValidChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";

/**
 * Where the home page's mini chat is: in the side panel, popped out as a
 * panel docked bottom right of the window, or that panel folded to a pill.
 */
export type Dock = "sidebar" | "open" | "collapsed";

export type DockAction = "popOut" | "collapse" | "expand" | "close";

/** localStorage keys (remembered across visits). */
export const DOCK_KEY = "hype.miniChat.dock";
export const CHANNEL_KEY = "hype.miniChat.channel";

const DOCKS: readonly Dock[] = ["sidebar", "open", "collapsed"];

/** A stored dock, or the side panel when nothing (or junk) is stored. */
export function parseDock(raw: string | null): Dock {
	return DOCKS.find((dock) => dock === raw) ?? "sidebar";
}

/**
 * The next dock after a button press. Pop out opens the panel; collapse
 * folds an open panel to the pill; expand unfolds the pill; close puts the
 * chat back in the side panel from either.
 */
export function nextDock(dock: Dock, action: DockAction): Dock {
	switch (action) {
		case "popOut":
			return "open";
		case "collapse":
			return dock === "open" ? "collapsed" : dock;
		case "expand":
			return dock === "collapsed" ? "open" : dock;
		default:
			return "sidebar";
	}
}

/** The stored channel when it is a real channel id, else Global. */
export function parseChannel(raw: string | null): string {
	return raw && isValidChannel(raw) ? raw : GLOBAL_CHANNEL;
}
