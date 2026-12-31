// The HUDs this PC has (src-tauri/src/custom/huds.rs), and the words of the
// window before one moves (components/hud-window.tsx).
import { formatBytes } from "./format";
import type { ModSource } from "./gamebanana";

export interface Hud {
	/** In `tf/custom`; false: parked in `tf/custom_disabled`. */
	enabled: boolean;
	fileCount: number;
	/** What it is called in the launcher's builder, when it was made there. */
	made?: string | null;
	/** The folder or file it has there. */
	name: string;
	/** Its key in Downloads, when it was installed from there. */
	pack: string | null;
	size: number;
	/** Where a GameBanana one comes from. */
	source?: ModSource | null;
}

/** A HUD of the builder (src-tauri/src/custom/built_hud/design.rs). */
export interface HudDesign {
	/** The font files the player added; `data` is base64. */
	fonts: { data: string; id: string; name: string }[];
	/** The layout as JSON text. */
	layout: string;
}

/** Part of `Commands` in types.ts. */
export interface HudCommands {
	/**
	 * Builds the HUD, puts it in `tf/custom` and parks the ones that are on.
	 * `GAME_RUNNING` while TF2 runs: the HUD is built and kept.
	 */
	install_built_hud: {
		args: { design: HudDesign };
		result: { folder: string; parked: string[] };
	};
	/** In the order TF2 loads them, then the parked ones. */
	list_huds: { args: undefined; result: Hud[] };
	/** The entries an install of this mod, or turning it on, turns off. */
	list_mod_conflicts: { args: { key: string }; result: string[] };
	park_hud: { args: { name: string }; result: null };
	/** Only a HUD with `made`. */
	read_built_hud: {
		args: { enabled: boolean; name: string };
		result: HudDesign;
	};
	/** The builder's HUD as a zip that unpacks into `tf/custom`. */
	save_built_hud: { args: { design: HudDesign; dest: string }; result: null };
	/** One HUD as a zip that unpacks into `tf/custom`. */
	save_hud_file: {
		args: { dest: string; enabled: boolean; name: string };
		result: null;
	};
	/** A layout file, which the builder opens here and on titan.tf. */
	save_hud_layout: { args: { dest: string; layout: string }; result: null };
	/** TF2's own fonts for the builder's board; `data` is base64. */
	tf2_hud_fonts: {
		args: undefined;
		result: { data: string; family: string }[];
	};
	/** What Steam says; null when it doesn't (macOS, no Steam). */
	tf2_running: { args: undefined; result: boolean | null };
	/** Parks every other HUD that is on. `enabled`: where this one is now. */
	use_hud: { args: { enabled: boolean; name: string }; result: string[] };
}

const VPK = /(?:_dir)?\.vpk$/iu;

/** Its name where it was made or comes from, else its folder or file. */
export function hudName(
	{ made, name, pack, source }: Pick<Hud, "made" | "name" | "pack" | "source">,
	packs: readonly { key: string; name: string }[]
): string {
	return (
		packs.find((p) => p.key === pack)?.name ??
		source?.name ??
		made ??
		name.replace(VPK, "")
	);
}

function placeOf({ made, pack, source }: Hud): string {
	if (pack) {
		return "From Downloads";
	}
	if (source) {
		return "From GameBanana";
	}
	return made ? "Made in the builder" : "Found in your custom folder";
}

export const hudSource = (hud: Hud) =>
	`${placeOf(hud)} · ${formatBytes(hud.size)}`;

/** TF2 reads `tf/custom` by name, so the first enabled HUD is in use. */
export function splitHuds(huds: readonly Hud[]) {
	const [inUse = null, ...alsoOn] = huds.filter((h) => h.enabled);
	return { alsoOn, inUse, parked: huds.filter((h) => !h.enabled) };
}

/** What TF2 shows once a HUD that is on has gone. `left`: the others on. */
export const afterHud = ([next]: readonly string[]) =>
	`TF2 ${next ? `uses ${next}` : "shows its own HUD"} the next time the game starts.`;

export interface PlanCheck {
	text: string;
	title: string;
	tone: "info" | "ok" | "stop" | "swap";
}

export interface HudPlan {
	about: string;
	/** The button. */
	action: string;
	/** After the first one, which says whether TF2 is running. */
	checks: PlanCheck[];
	/** It can't be taken back. */
	danger?: boolean;
	/** TF2 doesn't have it loaded, so it may be open. */
	parked?: boolean;
	run: () => void;
	title: string;
}

/** `entry`: the folder or file it has in `tf/custom`. */
export const goesIn = (entry: string): PlanCheck => ({
	text: `As ${entry}. Nothing else in TF2 is touched.`,
	title: "Goes into TF2's custom folder",
	tone: "ok",
});

/** Said once a HUD is on: TF2 uses one, so the others were turned off. */
export const hudIsOn = (name: string, others: readonly string[]): string =>
	others.length > 0
		? `${name} is on. Turned off: ${others.join(", ")}.`
		: `${name} is on.`;

/** The ones that make room, by name. */
export function makesRoom(
	names: readonly string[],
	text = "It gets parked, not deleted. Switch back any time in HUDs."
): PlanCheck[] {
	return names.length === 0
		? []
		: [
				{
					text,
					title: `${names.join(", ")} ${names.length > 1 ? "are" : "is"} in use now`,
					tone: "swap",
				},
			];
}
