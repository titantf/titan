// Data shapes of the contracts hub. The wire types live in
// `@hype/contracts/contracts-hub` (the API returns them); the page-only
// shapes (actions) are here; filters: `@hype/contracts/contracts-hub-view`.
import type { EntryFee } from "@hype/contracts/contract-entry-fee";

export type {
	ClassTier,
	Compare,
	ContractKind,
	ContractStatus,
	ContractsHub,
	HubContract,
	HubGroup,
	HubPack,
	HubPackStep,
	HubReward,
	HubTask,
	LawFilter,
	LawMapRule,
	LawPlayerFilter,
	LawRule,
	LawTargetFilter,
	RewardKind,
	TfClassName,
} from "@hype/contracts/contracts-hub";

/** What the page can ask for. The container wires these to the API. */
export interface HubActions {
	onClaim: (ids: string[]) => void;
	onDrop: (id: string) => void;
	onPin: (id: string, pinned: boolean) => void;
	/** A promise it gives fails when the report was refused, and says why itself. */
	onReport: (id: string, body: { message: string; reason: string }) => unknown;
	/**
	 * Take a job, side or class contract off the board (`id`: the board
	 * card's, `fee`: the entry fee the player confirmed). Resolves to the refusal in plain words, or null once taken.
	 */
	onTake: (id: string, fee?: EntryFee) => Promise<string | null>;
	/** Ids with a request in flight. */
	pending: string[];
}

/** The filters and sort of the page (in the URL, run by the API). */
export type {
	HubFacet,
	HubFacets,
	HubLayout,
	HubSort,
	HubStatus,
	HubView,
	HubViewResult,
} from "@hype/contracts/contracts-hub-view";
