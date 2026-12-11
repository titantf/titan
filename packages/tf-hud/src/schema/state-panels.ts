// The panels each colour state of the theme lights, by TF2 panel name: the
// compiler animates them in the state's event, the builder previews them.

import type { ThemeColour } from "./layout";

export type StateColour = Exclude<ThemeColour, "text" | "numbers">;

export const STATE_PANELS = {
	ammoLow: ["AmmoInClip", "AmmoInReserve", "AmmoNoClip"],
	healthBuffed: ["PlayerStatusHealthValue"],
	healthLow: ["PlayerStatusHealthValue"],
	uberCharged: ["ChargeLabel", "ChargeMeter"],
} as const satisfies Record<StateColour, readonly string[]>;
