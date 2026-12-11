// Starting points for the builder, each a complete layout that builds into a
// good HUD as it is: TF2's look with modern touches, a minimal competitive
// layout, health and ammo centred under the crosshair, and a large print one.

import type { HudLayout, HudLayoutInput } from "../schema/layout";
import { hudLayoutSchema } from "../schema/layout";
import {
	at,
	fromCentre,
	fromEnd,
	RED_HITMARKER,
	TF2_FONTS,
	YELLOW_DAMAGE,
} from "./shared";

const TF2_LIKE: HudLayoutInput = {
	fonts: TF2_FONTS,
	name: "TF2 Plus",
	schemaVersion: 1,
	screens: {
		game: {
			elements: {
				damage: { parts: { lastDamage: {} }, ...YELLOW_DAMAGE },
				hitmarker: RED_HITMARKER,
				killfeed: { settings: { lines: 5 } },
			},
		},
	},
	toggles: {
		hitmarker: true,
		minmode: false,
		streamer: false,
		transparent: false,
	},
};

const COMPETITIVE: HudLayoutInput = {
	fonts: TF2_FONTS,
	name: "Comp",
	schemaVersion: 1,
	screens: {
		game: {
			elements: {
				ammo: {
					parts: {
						clip: {
							font: { font: "build", size: 36 },
							placement: { tall: 40, wide: 60, x: at(0), y: at(0) },
						},
						noClip: {
							font: { font: "build", size: 36 },
							placement: { tall: 40, wide: 90, x: at(0), y: at(0) },
						},
						reserve: {
							font: { font: "build", size: 18 },
							placement: { tall: 24, wide: 50, x: at(64), y: at(12) },
						},
					},
					placement: {
						tall: 45,
						wide: 120,
						x: fromCentre(60),
						y: fromCentre(50),
					},
				},
				chat: {
					placement: { tall: 100, wide: 260, x: at(10), y: fromEnd(190) },
				},
				damage: YELLOW_DAMAGE,
				health: {
					parts: {
						max: { visible: false },
						value: {
							font: { font: "build", size: 36 },
							placement: { tall: 40, wide: 120, x: at(0), y: at(0) },
						},
					},
					placement: {
						tall: 120,
						wide: 250,
						x: fromCentre(-180),
						y: fromCentre(50),
					},
				},
				hitmarker: RED_HITMARKER,
				killfeed: { settings: { lineSpacing: 2, lines: 4 } },
				uber: {
					placement: {
						tall: 70,
						wide: 130,
						x: fromCentre(-65),
						y: fromCentre(100),
					},
				},
			},
		},
	},
	theme: {
		colours: {
			ammoLow: "#ff5a4f",
			healthBuffed: "#57b8ff",
			healthLow: "#ff5a4f",
			numbers: "#f4f1e8",
			uberCharged: "#ff63c4",
		},
		fonts: {},
	},
	toggles: {
		hitmarker: true,
		minmode: true,
		streamer: false,
		transparent: false,
	},
};

const CENTRED: HudLayoutInput = {
	fonts: TF2_FONTS,
	name: "Centre Stage",
	schemaVersion: 1,
	screens: {
		game: {
			elements: {
				ammo: { placement: { x: fromCentre(60), y: fromCentre(48) } },
				damage: YELLOW_DAMAGE,
				health: { placement: { x: fromCentre(-200), y: fromCentre(10) } },
				hitmarker: RED_HITMARKER,
				itemMeter: { placement: { x: fromCentre(60), y: fromCentre(96) } },
				metal: { placement: { x: fromCentre(160), y: fromCentre(-20) } },
				uber: { placement: { x: fromCentre(-65), y: fromCentre(110) } },
			},
		},
	},
	theme: {
		colours: { healthBuffed: "#57b8ff", healthLow: "#ff5a4f" },
		fonts: {},
	},
	toggles: {
		hitmarker: true,
		minmode: false,
		streamer: false,
		transparent: false,
	},
};

const LARGE_PRINT: HudLayoutInput = {
	fonts: TF2_FONTS,
	name: "Large Print",
	schemaVersion: 1,
	screens: {
		game: {
			elements: {
				ammo: {
					parts: {
						clip: { font: { font: "build", size: 40, weight: 700 } },
						noClip: { font: { font: "build", size: 40, weight: 700 } },
						reserve: { font: { font: "build", size: 22, weight: 700 } },
					},
				},
				chat: {
					parts: {
						history: { font: { font: "verdana", size: 13, weight: 700 } },
					},
				},
				damage: YELLOW_DAMAGE,
				health: {
					parts: {
						value: {
							font: { font: "build", size: 30, weight: 700 },
							placement: { tall: 36, wide: 90, x: at(56), y: at(43) },
						},
					},
				},
				killfeed: {
					settings: {
						font: { font: "verdana", size: 12, weight: 700 },
						lineHeight: 20,
					},
				},
			},
		},
	},
	theme: { colours: { numbers: "#ffffff", text: "#ffffff" }, fonts: {} },
	toggles: {
		hitmarker: false,
		minmode: false,
		streamer: false,
		transparent: false,
	},
};

export interface HudPreset {
	description: string;
	id: string;
	layout: HudLayout;
}

export const HUD_PRESETS: readonly HudPreset[] = [
	{
		description:
			"TF2's own HUD with yellow damage numbers, a hitmarker and your last hit.",
		id: "tf2plus",
		layout: TF2_LIKE,
	},
	{
		description: "Minimal: no backgrounds, big numbers next to the crosshair.",
		id: "comp",
		layout: COMPETITIVE,
	},
	{
		description:
			"Health and ammo either side of the crosshair, the rest where TF2 puts it.",
		id: "centred",
		layout: CENTRED,
	},
	{
		description: "Bigger, bolder numbers and text, white on the screen.",
		id: "large",
		layout: LARGE_PRINT,
	},
].map((preset) => ({
	...preset,
	layout: hudLayoutSchema.parse(preset.layout),
}));
