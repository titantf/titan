/**
 * The player's own figure in the lobby: which class and team it shows and
 * what it wears. Pure (bun-tested in lobby-look.test.ts).
 *
 * `lobbyLook()` is the ONE place the look is made. Today it gives the class
 * and team the player picked (or plays right now) and no cosmetics, the
 * stock model: there is no worn-look API yet (Engineering). When it exists,
 * its items plug in here and nowhere else.
 *
 * `lobbyModels()` turns a look into model files through `resolveLook` (the
 * worn look's manifest resolver). Until the asset tool publishes a manifest,
 * a stock manifest in code lists the nine class models of the test
 * conversion (no manifest file is fetched for them).
 */
import type {
	WornLook,
	WornManifest,
	WornModels,
} from "@/components/worn-look/look";
import { resolveLook } from "@/components/worn-look/look";
import type { TfClass } from "@/lib/class-avatar";
import { isTfClass, TF_CLASSES } from "@/lib/class-avatar";

import type { LivePlayer } from "../types";

export type LobbyTeam = "red" | "blu";

/** What the lobby figure shows: a worn look whose team is always set. */
export type LobbyLook = WornLook & { team: LobbyTeam };

/** The class and team a player picked on this device. */
export interface LookPick {
	class: TfClass;
	team: LobbyTeam;
}

/** localStorage: `{ [steamId]: LookPick }`, one entry per player on the device. */
export const LOOK_STORAGE_KEY = "titan.lobby.look";

const isTeam = (value: unknown): value is LobbyTeam =>
	value === "red" || value === "blu";

function asPick(value: unknown): LookPick | null {
	if (!value || typeof value !== "object") {
		return null;
	}
	const { class: tfClass, team } = value as Record<string, unknown>;
	return isTfClass(tfClass) && isTeam(team) ? { class: tfClass, team } : null;
}

/** Every valid saved pick; anything broken or foreign is dropped. */
export function parseSavedLooks(raw: string | null): Record<string, LookPick> {
	let parsed: unknown;
	try {
		parsed = raw ? JSON.parse(raw) : null;
	} catch {
		return {};
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {};
	}
	const out: Record<string, LookPick> = {};
	for (const [steamId, value] of Object.entries(parsed)) {
		const pick = asPick(value);
		if (pick) {
			out[steamId] = pick;
		}
	}
	return out;
}

/** The stored text after `steamId` picked `pick`; other players' picks stay. */
export function savePick(
	raw: string | null,
	steamId: string,
	pick: LookPick
): string {
	return JSON.stringify({ ...parseSavedLooks(raw), [steamId]: pick });
}

/** The class and team a player is playing right now, when they are known. */
export function livePick(
	player: LivePlayer | null | undefined
): LookPick | null {
	if (!player) {
		return null;
	}
	return asPick({ class: player.className, team: player.team });
}

/** The next or previous class in the game's order, wrapping around. */
export function stepClass(tfClass: TfClass, by: 1 | -1): TfClass {
	const at = TF_CLASSES.indexOf(tfClass);
	const next = (at + by + TF_CLASSES.length) % TF_CLASSES.length;
	return TF_CLASSES[next] ?? tfClass;
}

/**
 * The look of the lobby figure. What the player plays right now wins over
 * their pick on this device, which wins over `fallback` (the stage's stock
 * class for a first visit or a signed-out visitor, RED).
 */
export function lobbyLook({
	live,
	saved,
	fallback,
}: {
	live: LookPick | null;
	saved: LookPick | null;
	fallback: TfClass;
}): LobbyLook {
	const pick = live ?? saved ?? { class: fallback, team: "red" };
	return { class: pick.class, items: [], team: pick.team };
}

/**
 * The folder the stock class models are served from (TF2_ASSETS_DIR/spike in
 * development, /assets/tf2/spike/ on the asset host). The test conversion has
 * no manifest file and none is fetched: the names come from STOCK_MANIFEST
 * below, and asset-names.test.ts holds them against the served files.
 */
export const STOCK_MODEL_DIR = "/assets/tf2/spike/";

/** The nine class models of the test conversion, as a manifest (in code). */
export const STOCK_MANIFEST: WornManifest = {
	classes: Object.fromEntries(
		TF_CLASSES.map((c) => [
			c,
			{ model: `models__player__${c === "demoman" ? "demo" : c}.glb` },
		])
	),
	items: {},
	version: 1,
};

/** The model files of a look, or null when the class has no model. */
export function lobbyModels(
	look: LobbyLook,
	manifest: WornManifest = STOCK_MANIFEST,
	modelDir: string = STOCK_MODEL_DIR
): WornModels | null {
	return resolveLook(manifest, modelDir, look);
}
