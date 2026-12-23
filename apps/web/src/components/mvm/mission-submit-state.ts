// The "Submit to Workshop" form of a mission (titantf/titan#1490, #1531): the
// values it starts from, what is wrong with them, and the body it sends.
import {
	MISSION_ENTRY_LIMITS as LIMITS,
	type MissionEntry,
	type MissionScreenshot,
	type MissionSubmitBody,
} from "@hype/contracts/mission-submissions";
import type { MissionTier } from "@hype/contracts/staff-map-pools";

/** Gems a player needs for a first entry; they are not charged. */
export const GEMS_REQUIRED = 10;

/** One row of the Workshop form's picture list. */
export type PictureRow = Record<keyof MissionScreenshot, string>;

export interface SubmitValues
	extends Omit<MissionEntry, "screenshots" | "tier"> {
	/** What is new, for the changelog; only a new version has one. */
	note: string;
	screenshots: PictureRow[];
	/** "" until the maker picks one. */
	tier: MissionTier | "";
}

/** A first entry starts with the mission's name and nothing else. */
export const firstValues = (name: string): SubmitValues => ({
	allowCopy: false,
	description: "",
	note: "",
	screenshots: [],
	tags: [],
	thumbnail: "",
	tier: "",
	title: name,
});

/** A new version starts from what the entry says now. */
export const entryValues = (entry: MissionEntry): SubmitValues => ({
	...entry,
	note: "",
	screenshots: entry.screenshots.map((row) => ({ ...row })),
});

const FULL_LINK = /^https?:\/\/\S+$/iu;

const isLink = (url: string): boolean =>
	FULL_LINK.test(url.trim()) && url.trim().length <= LIMITS.url;

function pictureProblem(rows: readonly PictureRow[]): string | null {
	if (rows.length > LIMITS.screenshots) {
		return `Use up to ${LIMITS.screenshots} pictures.`;
	}
	if (rows.some((row) => !isLink(row.url))) {
		return "Every picture needs an upload or a full link (https://…). Remove rows you don't use.";
	}
	if (rows.some((row) => row.title.length > LIMITS.screenshotTitle)) {
		return `Keep picture titles to ${LIMITS.screenshotTitle} characters.`;
	}
	if (
		rows.some((row) => row.description.length > LIMITS.screenshotDescription)
	) {
		return `Keep picture descriptions to ${LIMITS.screenshotDescription} characters.`;
	}
	return null;
}

function tagProblem(tags: readonly string[]): string | null {
	if (tags.length > LIMITS.tags) {
		return `Use up to ${LIMITS.tags} tags.`;
	}
	return tags.some((tag) => tag.length > LIMITS.tag)
		? `Keep each tag to ${LIMITS.tag} characters.`
		: null;
}

/** What to say under each field; null where nothing is wrong. */
export const submitProblems = (values: SubmitValues) => ({
	description:
		values.description.length > LIMITS.description
			? `Keep the description to ${LIMITS.description.toLocaleString("en-US")} characters.`
			: null,
	pictures: pictureProblem(values.screenshots),
	tags: tagProblem(values.tags),
	thumbnail:
		values.thumbnail.trim() && !isLink(values.thumbnail)
			? "Upload a picture or use a full link (https://…)."
			: null,
	tier: values.tier ? null : "Pick a difficulty.",
	title: values.title.trim() ? null : "Give it a title.",
});

/** The body of POST, trimmed; the tier is picked by then. */
export const submitBody = ({
	note,
	tier,
	...values
}: SubmitValues): MissionSubmitBody => ({
	...values,
	note: note.trim(),
	screenshots: values.screenshots.map((row) => ({
		description: row.description.trim(),
		title: row.title.trim(),
		url: row.url.trim(),
	})),
	thumbnail: values.thumbnail.trim(),
	tier: tier || "other",
	title: values.title.trim(),
});
