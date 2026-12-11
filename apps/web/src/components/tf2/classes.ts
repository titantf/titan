// The nine TF2 classes as the TF2 screens name them, in TF2's own order.

import type { TfClass } from "@hype/tf-stage";
import { TF_CLASSES } from "@hype/tf-stage";

const NAMES: Readonly<Record<TfClass, string>> = {
	demoman: "Demoman",
	engineer: "Engineer",
	heavy: "Heavy",
	medic: "Medic",
	pyro: "Pyro",
	scout: "Scout",
	sniper: "Sniper",
	soldier: "Soldier",
	spy: "Spy",
};

/** Scout to Spy. */
export const CLASSES: readonly { id: TfClass; name: string }[] = TF_CLASSES.map(
	(id) => ({ id, name: NAMES[id] })
);

export function classTitle(cls: TfClass): string {
	return NAMES[cls];
}
