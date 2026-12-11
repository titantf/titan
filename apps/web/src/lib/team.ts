/**
 * Team themes: the TF2 team colour a viewer picked as the site's brand colour.
 * BLU is Titan blue and the default. The choice lives in a cookie, so the
 * server can put `data-team` on <html> and the first paint already has the
 * right colour (tokens: `[data-team]` in @hype/ui globals.css).
 */
export const TEAMS = [
	{ id: "blu", label: "BLU", name: "Blue", swatch: "bg-team-blu" },
	{ id: "red", label: "RED", name: "Red", swatch: "bg-team-red" },
	{ id: "ylw", label: "YLW", name: "Yellow", swatch: "bg-team-ylw" },
	{ id: "grn", label: "GRN", name: "Green", swatch: "bg-team-grn" },
] as const;

export type Team = (typeof TEAMS)[number]["id"];

export const DEFAULT_TEAM: Team = "blu";

/** Preference cookie: one of the team ids, kept for a year. */
export const TEAM_COOKIE = "titan-team";
export const TEAM_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Any stored or attribute value to a team; unknown values are the default. */
export function parseTeam(value: string | null | undefined): Team {
	return TEAMS.find((team) => team.id === value)?.id ?? DEFAULT_TEAM;
}

/** The `data-team` attribute for <html>: none for the default team. */
export function teamAttribute(team: Team): Team | undefined {
	return team === DEFAULT_TEAM ? undefined : team;
}
