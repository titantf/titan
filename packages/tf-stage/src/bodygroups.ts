// Body groups: the parts of a class model that come in more than one choice
// (TF2's bodygroups: Spy's disguise mask, Heavy's spare hands, the hat hair).
// The class GLB names each part's group and choice; an item sets the choice
// it needs, and only while it is worn and its model is on.

import type * as Three from "three";

/** Body group name to the choice an item sets, such as { hat: 1 }. */
export type BodygroupChoices = Readonly<Record<string, number>>;

/** The choice each body group shows for these sets of choices: what one
 * sets, the highest if two set one group. Groups none sets show choice 0. */
export function bodygroupChoices(
	sets: Iterable<BodygroupChoices | undefined>
): Map<string, number> {
	const chosen = new Map<string, number>();
	for (const set of sets) {
		for (const [group, choice] of Object.entries(set ?? {})) {
			chosen.set(group, Math.max(chosen.get(group) ?? 0, choice));
		}
	}
	return chosen;
}

/**
 * Shows each body group's chosen mesh and hides its others, as TF2 does: a
 * class model holds every choice and shows choice 0 unless an item sets
 * another.
 */
function showChoices(
	merc: Three.Object3D,
	chosen: ReadonlyMap<string, number>
): void {
	merc.traverse((child) => {
		const group = child.userData.bodygroup;
		if (typeof group !== "string") {
			return;
		}
		const choice = Number(child.userData.choice ?? 0);
		child.visible = choice === (chosen.get(group) ?? 0);
	});
}

/** What each item worn on a class model sets, one entry per wear. Kept
 * beside the model rather than in its userData, which three.js copies as
 * JSON when the model is cloned. */
const worn = new WeakMap<Three.Object3D, Set<BodygroupChoices>>();

/** Shows what the items worn on the class model set; choice 0 elsewhere. */
export function showWornBodygroups(merc: Three.Object3D): void {
	showChoices(merc, bodygroupChoices(worn.get(merc) ?? []));
}

/**
 * Puts one item's body group choices on the class model, on top of what the
 * items already worn set. Call it only once the item is on: a model that
 * never loaded must not hide the hair or the head it was meant to cover.
 * Answers how to take them off again; each group then shows what the items
 * still worn set, so a group two items hide stays hidden until both are
 * off. Taking off twice changes nothing.
 */
export function wearBodygroups(
	merc: Three.Object3D,
	choices: BodygroupChoices | undefined
): () => void {
	const asked = Object.fromEntries(
		Object.entries(choices ?? {}).filter(([, choice]) => choice > 0)
	);
	if (Object.keys(asked).length === 0) {
		return () => undefined;
	}
	let wearing = worn.get(merc);
	if (!wearing) {
		wearing = new Set();
		worn.set(merc, wearing);
	}
	wearing.add(asked);
	showWornBodygroups(merc);
	return () => {
		if (wearing.delete(asked)) {
			showWornBodygroups(merc);
		}
	};
}
