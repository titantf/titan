// When the hourly New Year fireworks are, in words, for the contract that asks
// to see one (./newyear-show.ts). They go round the world and are over by noon
// UTC on 1 January, so "on 1 January" alone sends a player in America to a
// show that has already been. The website and the game both show this text.
import { NEWYEAR_SHOW } from "./mode-modules";

export const SHOW_HOURS =
	"First show: 31 Dec, 10:00 UTC. Last: 1 Jan, 12:00 UTC.";

/** A task's text, with the hours of the shows when it asks for one. */
export function withShowHours(text: string, module: string): string {
	// A text that has its hours already stays as staff wrote it.
	if (module !== NEWYEAR_SHOW || text === "" || text.includes("UTC")) {
		return text;
	}
	return `${text} ${SHOW_HOURS}`;
}
