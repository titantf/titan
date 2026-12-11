// The nine TF2 classes and how the stage stands each one. The class list
// itself is @hype/tf-equipped's, shared with the Steam backpack reader.

import type { TfClass } from "@hype/tf-equipped";
import { TF_CLASSES } from "@hype/tf-equipped";

export function isTfClass(value: string): value is TfClass {
	return (TF_CLASSES as readonly string[]).includes(value);
}

/** How tall each class stands next to the others, a Medic being 1. */
export const CLASS_HEIGHTS: Readonly<Record<TfClass, number>> = {
	demoman: 0.97,
	engineer: 0.9,
	heavy: 1.07,
	medic: 1,
	pyro: 0.97,
	scout: 0.94,
	sniper: 1.02,
	soldier: 0.98,
	spy: 1,
};

/** Where the merc turns at rest: a three-quarter view, like TF2's loadout. */
export const STAGE_YAW = -0.42;

/** A class whose stand pose points the gun at the camera turns further, so
 * the weapon reads side-on as in TF2's loadout. */
export const CLASS_YAW: Partial<Readonly<Record<TfClass, number>>> = {
	heavy: -0.95,
};

/** The weapon slots a class stands for, in the order TF2's loadout picks the
 * one in the merc's hands. */
export const HELD_ORDER = ["primary", "secondary", "melee"] as const;

/** A weapon slot a merc can hold. */
export type HeldSlot = (typeof HELD_ORDER)[number];
