/**
 * The five Appearance modes and the one rule every theme picker follows
 * (Settings tiles, the account menu, the phone account sheet, the signed-out
 * Explore menu). A mode is a next-themes theme plus a depth on <html>
 * (lib/accent.ts), saved on the account as `customization.dark`.
 *
 * Active mode: theme `light` is Light; theme `dark` is Classic Titan when the
 * depth is `classic`, Dark when it is `dim`, else Lights out; anything else
 * (the system theme) is System.
 */
import type { Depth } from "./accent";

export const MODES = [
	{ dark: 0, depth: "black", id: "system", label: "System", theme: "system" },
	{ dark: 2, depth: "black", id: "light", label: "Light", theme: "light" },
	{ dark: 1, depth: "dim", id: "dark", label: "Dark", theme: "dark" },
	{
		dark: 3,
		depth: "black",
		id: "lightsout",
		label: "Lights out",
		theme: "dark",
	},
	{
		dark: 4,
		depth: "classic",
		id: "classic",
		label: "Classic Titan",
		theme: "dark",
	},
] as const satisfies readonly {
	dark: number;
	depth: Depth;
	id: string;
	label: string;
	theme: "system" | "light" | "dark";
}[];

export type Mode = (typeof MODES)[number];
export type ModeId = Mode["id"];

const SYSTEM: Mode = MODES[0];

export function modeById(id: ModeId): Mode {
	return MODES.find((mode) => mode.id === id) ?? SYSTEM;
}

/** The active mode for a next-themes theme and the depth on <html>. */
export function modeOf(theme: string | undefined, depth: Depth): ModeId {
	if (theme === "light") {
		return "light";
	}
	if (theme === "dark") {
		if (depth === "classic") {
			return "classic";
		}
		return depth === "dim" ? "dark" : "lightsout";
	}
	return "system";
}

/** The account's `customization.dark` number to its mode (null: unknown). */
export function modeFromAccount(dark: number): Mode | null {
	return MODES.find((mode) => mode.dark === dark) ?? null;
}

/**
 * Where a pick lands. Settings' tiles take the mode's own depth. The menus
 * (`keepDepth`) read "Dark" as either dark depth, so they keep the depth
 * there is and change it only to enter or leave Classic Titan.
 */
export function settle(
	id: ModeId,
	currentDepth: Depth,
	keepDepth = false
): { dark: number; depth: Depth; theme: Mode["theme"] } {
	const mode = modeById(id);
	const depth =
		keepDepth && currentDepth !== "classic" && mode.depth !== "classic"
			? currentDepth
			: mode.depth;
	return {
		dark: modeById(modeOf(mode.theme, depth)).dark,
		depth,
		theme: mode.theme,
	};
}

/**
 * The account value this browser last took in or saved (localStorage), so
 * the account's mode is brought in only when it changes on another device,
 * never over a pick made here (components/site/look-sync.tsx).
 */
export const ACCOUNT_MODE_KEY = "titan-account-mode";

export function readAccountMode(): number | null {
	try {
		const value = window.localStorage.getItem(ACCOUNT_MODE_KEY);
		return value === null ? null : Number(value);
	} catch {
		return null;
	}
}

export function rememberAccountMode(dark: number) {
	try {
		window.localStorage.setItem(ACCOUNT_MODE_KEY, String(dark));
	} catch {
		// Private mode without storage: the account still has the value.
	}
}
