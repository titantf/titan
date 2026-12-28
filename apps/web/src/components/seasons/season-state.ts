import type { SeasonDto } from "@hype/contracts/progression";

/**
 * Where a season stands: `running`, `counting` once its time is up while the
 * last XP still comes in (the board can move and nobody is paid yet), and
 * `final` when its standings are frozen.
 */
export type SeasonState = "counting" | "final" | "running";

export function seasonState(
	{ endsAt, status }: Pick<SeasonDto, "endsAt" | "status">,
	now = Date.now()
): SeasonState {
	if (status === "frozen") {
		return "final";
	}
	return now < Date.parse(endsAt) ? "running" : "counting";
}
