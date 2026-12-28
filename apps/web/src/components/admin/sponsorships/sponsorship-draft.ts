// What the sponsorship form holds, and what an edit of it sends (#1363).
import type {
	SponsorshipDetail,
	SponsorshipUpdateInput,
} from "@hype/contracts/admin-sponsorships";

export interface Draft {
	description: string;
	link: string;
	rewardGems: string;
	server: string;
	status: "pending" | "rejected";
	youtubeHandle: string;
}

export const EMPTY: Draft = {
	description: "",
	link: "",
	rewardGems: "",
	server: "",
	status: "pending",
	youtubeHandle: "",
};

export const draftOf = (s: SponsorshipDetail): Draft => ({
	description: s.description,
	link: s.link,
	rewardGems: s.rewardGems === null ? "" : String(s.rewardGems),
	server: s.server,
	status: s.status === "rejected" ? "rejected" : "pending",
	youtubeHandle: s.youtubeHandle,
});

export const gemsOf = (text: string): number | null =>
	text.trim() === "" ? null : Number(text);

/**
 * Only the fields changed since the form opened: what another staff member
 * saved in the others meanwhile (the gems paid) stays.
 */
export function editsOf(start: Draft, draft: Draft): SponsorshipUpdateInput {
	const edits: SponsorshipUpdateInput = {};
	if (draft.description !== start.description) {
		edits.description = draft.description;
	}
	if (draft.link !== start.link) {
		edits.link = draft.link;
	}
	if (draft.rewardGems !== start.rewardGems) {
		edits.rewardGems = gemsOf(draft.rewardGems);
	}
	if (draft.server !== start.server) {
		edits.server = draft.server;
	}
	if (draft.status !== start.status) {
		edits.status = draft.status;
	}
	if (draft.youtubeHandle !== start.youtubeHandle) {
		edits.youtubeHandle = draft.youtubeHandle;
	}
	return edits;
}
