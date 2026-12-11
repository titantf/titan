// Team colours on the map page. The only hues besides the map's own pictures
// and the player's accent: RED and BLU, never a rainbow.

/** TF2's Team Spirit paint: fills on the page (bars, swatches), both themes. */
export const TEAM_FILL = { blu: "#5885a2", red: "#b8383b" } as const;

/** Brighter versions for heat painted on the dark overview plate. */
export const TEAM_HEAT = { blu: "#4aa3e8", red: "#f0503f" } as const;

/** Readable team text on the page background, light and dark. */
export const TEAM_TEXT = {
	blu: "text-sky-800 dark:text-sky-300",
	red: "text-red-800 dark:text-red-300",
} as const;
