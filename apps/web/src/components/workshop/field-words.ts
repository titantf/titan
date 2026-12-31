// What a refused workshop or vote form tells the player: the field by the name
// it has on the form, never by its name in the API ("file: Invalid input").

/** The fields as the forms label them. */
const LABELS: Record<string, string> = {
	banner: "Banner",
	category: "Category",
	changelog: "What changed?",
	creator: "I am the creator",
	description: "Description",
	endsAt: "Voting period",
	file: "File URL",
	itemDescription: "Description",
	itemImage: "Image",
	itemName: "Name",
	itemPrice: "Price",
	itemRarity: "Rarity",
	itemType: "Item type",
	mapTypes: "Map types",
	maxReward: "Max reward",
	minReward: "Min reward",
	missionTypes: "Mission types",
	options: "Options",
	quiz: "Quiz",
	screenshots: "Screenshots",
	source: "Source",
	tags: "Tags",
	thumbnail: "Thumbnail",
	title: "Title",
	type: "Submission type",
	weaponClass: "Classes",
	weaponDescription: "Description",
	weaponImage: "Image",
	weaponName: "Name",
	weaponRarity: "Rarity",
	weaponSlot: "Slot",
	weaponStats: "Weapon stats",
};

/** Fields that hold a web address. */
const LINKS = new Set([
	"banner",
	"file",
	"itemImage",
	"screenshots",
	"source",
	"thumbnail",
	"weaponImage",
]);

/** The checker's own words, not a sentence of ours. */
const CHECKER_WORDS_RE =
	/^(Invalid (input|option|URL|ISO|UUID|string|key|element)|Too (big|small)|Unrecognized)/u;
/** Ours that name the field themselves: "Title is required". */
const NAMES_FIELD_RE = / required$/u;

/** One refused field in words the player can act on. */
export function fieldProblem(field: string, message?: string): string {
	const label = Object.hasOwn(LABELS, field) ? LABELS[field] : undefined;
	if (message && !CHECKER_WORDS_RE.test(message)) {
		return !label || NAMES_FIELD_RE.test(message)
			? message
			: `${label}: ${message}`;
	}
	if (!label) {
		return "Something on the form is not right. Check it and send it again.";
	}
	return LINKS.has(field)
		? `${label}: use a full link that starts with https://`
		: `Check "${label}" and send it again.`;
}
