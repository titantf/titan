import { plainText, shownName } from "@hype/contracts/colour-codes";

/**
 * The chests of each rarity are all called "Chest", so their rarity goes
 * before the name.
 */
export const chestLabel = (chest: {
	colouredName?: string;
	name: string;
	quality: string;
}): string => {
	const name = shownName(chest);
	return plainText(name) === "Chest" ? `${chest.quality} ${name}` : name;
};
