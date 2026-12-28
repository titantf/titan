// What the owner of a sponsored server reads about a plugin they uploaded
// (titantf/titan#672). Pure, unit-tested.
import type {
	SponsoredPlugin,
	SponsoredPluginRollout,
} from "@hype/contracts/sponsored-plugin-uploads";

import type { Tone } from "@/components/admin/kit/status-pill";

export interface PluginStateText {
	label: string;
	text: string;
	tone: Tone;
}

const ROLLOUT: Record<SponsoredPluginRollout, PluginStateText> = {
	failed: {
		label: "Did not load",
		text: "Fix it and upload the new version with its source.",
		tone: "bad",
	},
	loaded: { label: "On your server", text: "", tone: "good" },
	off: {
		label: "Switched off",
		text: "Staff switched it off. Open a support ticket to ask why.",
		tone: "neutral",
	},
	removed: {
		label: "Removed",
		text: "It was taken off your server. A plugin stops at a map change.",
		tone: "neutral",
	},
	replaced: {
		label: "Replaced",
		text: "Your server uses another version of it.",
		tone: "neutral",
	},
	waiting: {
		label: "Approved",
		text: "It loads at a map change on your server.",
		tone: "accent",
	},
};

/** Whether the server has it, or is about to get it, so it can be removed. */
export const canRemovePlugin = ({
	rollout,
	state,
}: Pick<SponsoredPlugin, "rollout" | "state">): boolean =>
	state === "approved" && rollout !== "removed" && rollout !== "replaced";

/** The state of one plugin in words. */
export function sponsoredPluginState({
	message,
	reason,
	rollout,
	state,
}: Pick<
	SponsoredPlugin,
	"message" | "reason" | "rollout" | "state"
>): PluginStateText {
	if (state === "refused") {
		return { label: "Refused", text: reason, tone: "bad" };
	}
	if (state === "waiting") {
		return {
			label: "Waiting for staff",
			text: "You get a notification when they have decided.",
			tone: "wait",
		};
	}
	const shown = ROLLOUT[rollout ?? "waiting"];
	return message
		? { ...shown, text: `SourceMod says: ${message}. ${shown.text}` }
		: shown;
}
