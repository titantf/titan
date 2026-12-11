import type { Team } from "./scene";

/**
 * The Climb's RED and BLU: the team picker, the title's shadow and the 2D
 * climber when the stage did not load. The one place these colours live.
 */
export const CLIMB_TEAM_COLOR: Record<Team, string> = {
	blu: "#4f7fae",
	red: "#c8433f",
};

/** The title's hard drop shadow in a team's colour. */
export const titleShadow = (team: Team): string =>
	`4px 4px 0 ${CLIMB_TEAM_COLOR[team]}`;
