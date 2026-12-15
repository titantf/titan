// Data shapes of the contracts hub. The wire types live in
// `@hype/contracts/contracts-hub` (the API returns them); the page-only
// shapes (actions, filters) are here.
import type { ContractKind } from "@hype/contracts/contracts-hub";

export type {
	ClassTier,
	Compare,
	ContractKind,
	ContractStatus,
	ContractsHub,
	HubContract,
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
	onReport: (id: string, body: { message: string; reason: string }) => void;
	/** Start a challenge pack (or resume a dropped one). */
	onStart: (id: string) => void;
	/** Ids with a request in flight. */
	pending: string[];
}

export type KindFilter = ContractKind | "all";
export type ShowFilter = "open" | "ready" | "done";

export interface HubFilter {
	kind: KindFilter;
	show: ShowFilter;
}
