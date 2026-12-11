import type { ItemSpec, Quality } from "./item-spec";
import { KILLSTREAK_NAMES } from "./item-spec";

const LEADING_THE = /^The /u;

export const QUALITY_NAMES: Readonly<Record<Quality, string>> = {
	collectors: "Collector's",
	community: "Community",
	decorated: "Decorated Weapon",
	genuine: "Genuine",
	haunted: "Haunted",
	normal: "Normal",
	selfmade: "Self-Made",
	strange: "Strange",
	unique: "Unique",
	unusual: "Unusual",
	valve: "Valve",
	vintage: "Vintage",
};

/**
 * The name TF2 gives an item with these attributes, as in "Strange
 * Professional Killstreak Australium Rocket Launcher" or "Burning Flames Team
 * Captain". Unique is never written, and an unusual effect takes the place of
 * the word Unusual.
 */
export function specDisplayName(
	spec: ItemSpec,
	baseName: string,
	effectName?: string
): string {
	const words: string[] = [];
	if (spec.elevatedStrange && spec.quality !== "strange") {
		words.push(QUALITY_NAMES.strange);
	}
	if (spec.quality === "unusual" && effectName) {
		words.push(effectName);
	} else if (spec.quality && spec.quality !== "unique") {
		words.push(QUALITY_NAMES[spec.quality]);
	}
	if (spec.festivized) {
		words.push("Festivized");
	}
	if (spec.killstreak) {
		words.push(KILLSTREAK_NAMES[spec.killstreak]);
	}
	if (spec.australium) {
		words.push("Australium");
	}
	const base = words.length > 0 ? baseName.replace(LEADING_THE, "") : baseName;
	words.push(base);
	return words.join(" ");
}
