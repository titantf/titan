// The submission form's state: its fields, the values an edit starts from,
// and the request body it sends (submission-form.tsx).
import type { WorkshopDetail, WorkshopType } from "./types";

/**
 * The most the API keeps of each part (apps/server routes/workshop/schemas.ts).
 * It cuts a longer text without a word, so the form stops there (#4184).
 */
export const SUBMISSION_LIMITS = {
	changeDescription: 2000,
	changeTitle: 120,
	description: 20_000,
	itemDescription: 1000,
	itemName: 200,
	screenshotDescription: 300,
	screenshots: 20,
	screenshotTitle: 100,
	statDescription: 200,
	stats: 30,
	statType: 64,
	title: 200,
} as const;

/** What to say under a description that is too long to be kept whole. */
export const descriptionProblem = (description: string): string | null =>
	description.trim().length > SUBMISSION_LIMITS.description
		? `Keep it to ${SUBMISSION_LIMITS.description.toLocaleString("en-US")} characters.`
		: null;

interface Screenshot {
	description: string;
	title: string;
	url: string;
}
interface StatRow {
	description: string;
	type: string;
}

export interface FormState {
	changeDescription: string;
	changeTitle: string;
	creator: boolean;
	description: string;
	file: string;
	itemDescription: string;
	itemImage: string;
	itemName: string;
	/** Dollars as typed. */
	itemPrice: string;
	itemRarity: string;
	itemType: string;
	mapTypes: string[];
	missionTypes: string[];
	screenshots: Screenshot[];
	source: string;
	stats: StatRow[];
	tags: string[];
	thumbnail: string;
	title: string;
	type: WorkshopType;
	weaponClass: string[];
	weaponDescription: string;
	weaponImage: string;
	weaponName: string;
	weaponRarity: string;
	weaponSlot: string;
}

export type SetField = <K extends keyof FormState>(
	key: K,
	value: FormState[K]
) => void;

const EMPTY: FormState = {
	changeDescription: "",
	changeTitle: "",
	creator: true,
	description: "",
	file: "",
	itemDescription: "",
	itemImage: "",
	itemName: "",
	itemPrice: "0.00",
	itemRarity: "Common",
	itemType: "",
	mapTypes: [],
	missionTypes: [],
	screenshots: [],
	source: "",
	stats: [],
	tags: [],
	thumbnail: "",
	title: "",
	type: "Item",
	weaponClass: [],
	weaponDescription: "",
	weaponImage: "",
	weaponName: "",
	weaponRarity: "Common",
	weaponSlot: "Primary",
};

const orDefault = (value: string, fallback: string) => value || fallback;

export function initialState(initial?: WorkshopDetail): FormState {
	if (!initial) {
		return EMPTY;
	}
	const s = initial.submission;
	return {
		...EMPTY,
		creator: s.creator,
		description: s.description,
		file: s.file,
		itemDescription: s.itemDescription,
		itemImage: s.itemImage,
		itemName: s.itemName,
		itemPrice: (s.itemPrice / 100).toFixed(2),
		itemRarity: orDefault(s.itemRarity, EMPTY.itemRarity),
		itemType: s.itemType,
		mapTypes: s.mapTypes,
		missionTypes: s.missionTypes,
		screenshots: initial.images.map(({ description, title, url }) => ({
			description,
			title,
			url,
		})),
		source: s.source,
		stats: initial.stats.map(({ description, type }) => ({
			description,
			type,
		})),
		tags: s.tags,
		thumbnail: s.thumbnail,
		title: s.title,
		type: s.type,
		weaponClass: s.weaponClass,
		weaponDescription: s.weaponDescription,
		weaponImage: s.weaponImage,
		weaponName: s.weaponName,
		weaponRarity: orDefault(s.weaponRarity, EMPTY.weaponRarity),
		weaponSlot: orDefault(s.weaponSlot, EMPTY.weaponSlot),
	};
}

export const priceCents = (v: string) =>
	Math.max(0, Math.round(Number.parseFloat(v || "0") * 100) || 0);

export function toBody(f: FormState) {
	return {
		creator: f.creator,
		description: f.description,
		file: f.file.trim(),
		itemDescription: f.itemDescription,
		itemImage: f.itemImage.trim(),
		itemName: f.itemName,
		itemPrice: priceCents(f.itemPrice),
		itemRarity: f.type === "Item" ? f.itemRarity : "",
		itemType: f.itemType,
		mapTypes: f.mapTypes,
		missionTypes: f.missionTypes,
		screenshots: f.screenshots.filter((r) => r.url.trim()),
		source: f.source.trim(),
		tags: f.tags,
		thumbnail: f.thumbnail.trim(),
		title: f.title.trim(),
		type: f.type,
		weaponClass: f.weaponClass,
		weaponDescription: f.weaponDescription,
		weaponImage: f.weaponImage.trim(),
		weaponName: f.weaponName,
		weaponRarity: f.type === "Weapon" ? f.weaponRarity : "",
		weaponSlot: f.type === "Weapon" ? f.weaponSlot : "",
		weaponStats: f.stats.filter((r) => r.description.trim()),
	};
}

/**
 * What saving an edit sends: the submission, its line in the changelog, and the
 * last line the form was opened with: the server refuses the edit when somebody
 * changed the submission since (#6062).
 */
export const toEditBody = (
	form: FormState,
	opened: Pick<WorkshopDetail, "changelogs"> | undefined
) => ({
	...toBody(form),
	changelog: {
		description: form.changeDescription,
		title: form.changeTitle,
	},
	lastChangeId: opened ? (opened.changelogs.at(-1)?.id ?? null) : undefined,
});
