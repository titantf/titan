import type { TfClass } from "@/lib/class-avatar";

/** One cosmetic a player wore, as the API stores it (numbers only). */
export interface WornItem {
	def: number;
	effect?: number;
	/** Paint colour as an RGB integer. */
	paint?: number;
	paint2?: number;
	quality?: number;
	style?: number;
}

export interface WornLook {
	class: TfClass;
	items: WornItem[];
	team?: "red" | "blu";
}

/** `manifest.json` of the asset tool (hype-avatar BRIEF, slice A). */
export interface WornManifest {
	classes: Partial<Record<TfClass, { model: string }>>;
	/** Unusual effects the asset tool exported (fx/<id>.json), by effect id. */
	effects?: Record<string, { name: string }>;
	items: Record<
		string,
		{
			bodygroups?: Record<string, number>;
			models: Partial<Record<TfClass, string>>;
			name?: string;
			paintable?: boolean;
		}
	>;
	patch?: string;
	version: number;
}

/** What the viewer draws: model URLs, already resolved. */
export interface WornModels {
	bodygroups: Record<string, number>;
	/** Animation baked into the class model; the standing loop by default. */
	clip?: string;
	/** Unusual effect on the head; `base` is the folder that holds fx/. */
	effect?: { base: string; id: number };
	/** Holds the clip at this share of its length (0 to 1): a stance. */
	hold?: number;
	items: { paint?: string; url: string }[];
	player: string;
	team: "red" | "blu";
}

/** An RGB integer as "rrggbb"; anything out of range gives no paint. */
export function paintHex(paint: number | undefined): string | undefined {
	if (
		paint === undefined ||
		!Number.isInteger(paint) ||
		paint < 0 ||
		paint > 0xff_ff_ff
	) {
		return;
	}
	return paint.toString(16).padStart(6, "0");
}

/**
 * Resolves a stored look through the manifest. Items the manifest does not
 * know, or that have no model for this class, are skipped. The first worn
 * effect the manifest knows plays on the head. A class with no
 * model gives null: show the picture instead.
 *
 * `manifestUrl` is where the manifest came from (or, for a manifest held in
 * code, the folder of its files, ending in "/"); model paths are relative to
 * its folder.
 */
export function resolveLook(
	manifest: WornManifest,
	manifestUrl: string,
	look: WornLook
): WornModels | null {
	const base = manifestUrl.slice(0, manifestUrl.lastIndexOf("/") + 1);
	const player = manifest.classes[look.class]?.model;
	if (!player) {
		return null;
	}
	const bodygroups: Record<string, number> = {};
	const items: WornModels["items"] = [];
	let effect: WornModels["effect"];
	for (const worn of look.items) {
		const entry = manifest.items[String(worn.def)];
		const model = entry?.models[look.class];
		if (!(entry && model)) {
			continue;
		}
		Object.assign(bodygroups, entry.bodygroups);
		if (!effect && worn.effect && manifest.effects?.[String(worn.effect)]) {
			effect = { base, id: worn.effect };
		}
		items.push({
			paint: entry.paintable ? paintHex(worn.paint) : undefined,
			url: base + model,
		});
	}
	return {
		bodygroups,
		effect,
		items,
		player: base + player,
		team: look.team ?? "red",
	};
}

export type WornMode = "live3d" | "still" | "image";

/**
 * Live model, pre-rendered still, or the plain picture. Lists and phones
 * with reduced motion never open a canvas.
 */
export function wornMode({
	hasModel,
	hasStill,
	inList,
	webgl,
}: {
	hasModel: boolean;
	hasStill: boolean;
	inList: boolean;
	webgl: boolean;
}): WornMode {
	if (hasModel && webgl && !inList) {
		return "live3d";
	}
	return hasStill ? "still" : "image";
}
