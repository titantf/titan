/** Page copy that depends on how much there is to show (pure, unit tested). */

export const NO_PACKS =
	"No content packs yet. New packs show up here when they're released.";

/** The Content hero's big line and the sentence under it, from the page state. */
export function contentHeroCopy({
	hasData,
	offline,
	packs,
	running,
	tf2Found,
	toGet,
	updates,
}: {
	hasData: boolean;
	offline: boolean;
	packs: number;
	running: boolean;
	tf2Found: boolean;
	toGet: number;
	updates: number;
}) {
	if (!hasData) {
		return {
			blurb: "Looking at what's installed and what Titan offers.",
			headline: "Checking packs",
		};
	}
	if (!tf2Found) {
		return {
			blurb: "Set your Team Fortress 2 folder in Settings to install content.",
			headline: "Find TF2 first",
		};
	}
	if (running) {
		return {
			blurb: "You can switch pages while the packs install.",
			headline: "Downloading",
		};
	}
	if (packs === 0) {
		return offline
			? {
					blurb:
						"Titan can't be reached right now, so there's no pack list. Try Refresh in a moment.",
					headline: "No pack list",
				}
			: {
					blurb:
						"Titan servers need no extra content right now, so you can join without downloads.",
					headline: "No packs yet",
				};
	}
	if (toGet > 0) {
		const noun =
			updates === toGet
				? `${toGet === 1 ? "update" : "updates"} ready`
				: `${toGet === 1 ? "pack" : "packs"} to get`;
		return {
			blurb:
				"Pre-install the materials, models, sounds and maps Titan servers use, so joining needs no downloads.",
			headline: `${toGet} ${noun}`,
		};
	}
	return {
		blurb:
			"Everything Titan servers use is installed, so you join without waiting for downloads.",
		headline: "Ready to play",
	};
}

/** The Servers table's empty row: no servers at all, or none match the filter. */
export function serversEmptyText({
	region,
	total,
}: {
	region: string;
	total: number;
}) {
	if (region === "favorites") {
		return "Star a server to add it to favourites and the tray menu.";
	}
	return total === 0
		? "No servers are online right now."
		: "No servers match your search.";
}
