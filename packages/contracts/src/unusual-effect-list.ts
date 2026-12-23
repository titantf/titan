// Every effect an Unusual title can have (#1449), read from the generated rows
// (./unusual-hat-rows.ts, ./unusual-taunt-weapon-rows.ts). The server names effects from this list; clients
// get the name with the item, so they never load it.
import type { UnusualEffectView } from "./unusual-effects";
import { UNUSUAL_HAT_ROWS } from "./unusual-hat-rows";
import { UNUSUAL_TAUNT_WEAPON_ROWS } from "./unusual-taunt-weapon-rows";

/** What TF2 puts the effect on. */
export type UnusualKind = "hat" | "taunt" | "weapon";

export interface UnusualEffect extends UnusualEffectView {
	kind: UnusualKind;
	/** The game's particle system. */
	system: string;
}

export const UNUSUAL_EFFECTS: readonly UnusualEffect[] = [
	...UNUSUAL_HAT_ROWS,
	...UNUSUAL_TAUNT_WEAPON_ROWS,
].map((row) => {
	const [id, kind, system, name] = row.split("|") as [
		string,
		UnusualKind,
		string,
		string,
	];
	return { id: Number(id), kind, name, system };
});

const BY_ID = new Map(UNUSUAL_EFFECTS.map((effect) => [effect.id, effect]));

/** The effect with this id, or null for no effect or one not on the list. */
export const unusualEffect = (id: unknown): UnusualEffect | null =>
	(typeof id === "number" && BY_ID.get(id)) || null;

/**
 * The effect as the game snapshot sends it, "<kind> <particle system>"
 * (titan-hud/unusual-pure.sp reads it), or null. The game has a weapon effect
 * only per weapon model: the Scattergun's stands for all.
 */
export function unusualGameSpec(id: unknown): string | null {
	const effect = unusualEffect(id);
	if (!effect) {
		return null;
	}
	const suffix = effect.kind === "weapon" ? "_scattergun" : "";
	return `${effect.kind} ${effect.system}${suffix}`;
}

/** The effect with this id as clients get it, or null. */
export function unusualView(id: unknown): UnusualEffectView | null {
	const effect = unusualEffect(id);
	return effect ? { id: effect.id, name: effect.name } : null;
}
