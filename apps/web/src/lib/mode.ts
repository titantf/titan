/**
 * The six Appearance modes and the one rule every theme picker follows
 * (Settings tiles, the account menu, the phone account sheet, the signed-out
 * Explore menu). A mode is a next-themes theme plus a depth on <html>
 * (lib/accent.ts), saved on the account as the setting `appearance`.
 *
 * Active mode: theme `light` is Light; theme `dark` is Classic Titan when the
 * depth is `classic`, Navy when it is `navy`, Dark when it is `dim`, else
 * Lights out; anything else (the system theme) is System.
 */
import type { Depth } from "@/lib/accent";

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
	{ dark: 5, depth: "navy", id: "navy", label: "Navy", theme: "dark" },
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
		if (depth === "navy") {
			return "navy";
		}
		return depth === "dim" ? "dark" : "lightsout";
	}
	return "system";
}

/** The account's `appearance` to its mode (null: unknown). */
export function modeFromAccount(appearance: string): Mode | null {
	return MODES.find((mode) => mode.id === appearance) ?? null;
}

/**
 * Where a pick lands: the mode's own theme and depth, the same from every
 * picker (Settings' tiles and the menus list all six modes).
 */
export function settle(id: ModeId): {
	dark: number;
	depth: Depth;
	theme: Mode["theme"];
} {
	const mode = modeById(id);
	return { dark: mode.dark, depth: mode.depth, theme: mode.theme };
}

/**
 * The account value this browser last took in or saved (localStorage), so
 * the account's mode is brought in only when it changes on another device,
 * never over a pick made here (components/site/account-look.tsx).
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
