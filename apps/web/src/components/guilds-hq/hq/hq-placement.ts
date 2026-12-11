/** Desktop grid rows, written out so Tailwind sees every class. */
const ROW_START: Record<number, string> = {
	1: "lg:row-start-1",
	2: "lg:row-start-2",
	3: "lg:row-start-3",
};

/** Which of the HQ's lower panels are drawn (the members always are). */
export interface ShownPanels {
	level: boolean;
	rival: boolean;
	tools: boolean;
	trophies: boolean;
}

export interface PanelPlacement {
	activity: string;
	level: string;
	members: string;
	rival: string;
	tools: string;
	trophies: string;
}

/**
 * Where each lower panel of the HQ sits on the three-column desktop grid.
 * The right column holds the rival and the level; without both, the
 * members and the trophies take the whole width. Phones stack the panels
 * in source order and ignore these classes.
 */
export function panelPlacement(shown: ShownPanels): PanelPlacement {
	const left =
		shown.rival || shown.level
			? "lg:col-span-2 lg:col-start-1"
			: "lg:col-span-3";
	const levelRow = shown.rival ? 2 : 1;
	const bottom =
		ROW_START[
			Math.max(shown.trophies ? 2 : 1, shown.level ? levelRow : 1) + 1
		] ?? "";
	return {
		activity: `${shown.tools ? "lg:col-start-3" : "lg:col-span-3"} ${bottom}`,
		level: `lg:col-start-3 ${ROW_START[levelRow] ?? ""}`,
		members: `${left} lg:row-start-1`,
		rival: "lg:col-start-3 lg:row-start-1",
		tools: `lg:col-span-2 lg:col-start-1 ${bottom}`,
		trophies: `${left} lg:row-start-2`,
	};
}
