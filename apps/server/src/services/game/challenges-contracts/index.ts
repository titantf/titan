// Game domain: challenges-contracts — owned by the challenges-contracts domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - events `challenges.pin`, `challenges.quick.win` [value],
//   `contracts.accept` (imm), `contracts.abandon` (imm) [value],
//   `contracts.turnIn` (imm) [value];
// - counter prefixes `challenge`, `community`, `contract` (ids must belong to
//   the event's user; others are returned in `ignored`);
// - snapshot sections `challenges`, `contracts` (private), `community`
//   (public) and the server section `community`;
// - rev watches so website / job changes reach the game;
// - a players-chat `onPlaytime` listener: played seconds of the open contract.
// Reads live in routes/game/domains/challenges-contracts.ts; the overdue job in ./jobs.ts.
import {
	ChallengesSectionSchema,
	CommunitySectionSchema,
	CommunityServerSectionSchema,
	ContractsSectionSchema,
	challengesPin,
	challengesQuickWin,
	contractsAbandon,
	contractsAccept,
	contractsTurnIn,
} from "@hype/game-contract";

import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { onPlaytime } from "../players-chat";
import {
	applyChallengeCounters,
	applyPin,
	loadChallengesSection,
} from "./challenges";
import {
	applyCommunityCounters,
	loadCommunitySection,
	loadCommunityServerSection,
} from "./community";
import { addContractPlaytime } from "./contract-playtime";
import {
	applyAbandon,
	applyAccept,
	applyContractCounters,
	applyTurnIn,
	loadContractsSection,
} from "./contracts";
import { applyQuickWin } from "./quick";

let registered = false;

const userKey = (doc: Record<string, unknown>) =>
	doc.userId ? { userId: String(doc.userId) } : null;

/** Register the challenges-contracts domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(challengesPin, (ctx, payload) => applyPin(ctx, payload));
	registerEvent(challengesQuickWin, (ctx, payload) =>
		applyQuickWin(ctx, payload)
	);
	registerEvent(contractsAccept, (ctx, payload) => applyAccept(ctx, payload));
	registerEvent(contractsAbandon, (ctx, payload) => applyAbandon(ctx, payload));
	registerEvent(contractsTurnIn, (ctx, payload) => applyTurnIn(ctx, payload));

	registerCounterPrefix("challenge", applyChallengeCounters);
	registerCounterPrefix("community", applyCommunityCounters);
	registerCounterPrefix("contract", applyContractCounters);
	onPlaytime(async (ctx, { afk, total }) => {
		await addContractPlaytime(ctx, total - afk);
	});

	registerSnapshotSection("challenges", {
		load: loadChallengesSection,
		schema: ChallengesSectionSchema,
	});
	registerSnapshotSection("contracts", {
		load: loadContractsSection,
		schema: ContractsSectionSchema,
	});
	registerSnapshotSection("community", {
		load: loadCommunitySection,
		schema: CommunitySectionSchema,
	});
	registerServerSection("community", {
		load: () => loadCommunityServerSection(),
		schema: CommunityServerSectionSchema,
	});

	registerRevWatch({
		collection: "user_challenges",
		keyOf: userKey,
		sections: ["challenges"],
	});
	registerRevWatch({
		collection: "contract_runs",
		// What the section shows: playtime and progress stamps are not reloads.
		fields: [
			"acceptedAt",
			"category",
			"contractId",
			"score",
			"status",
			"userId",
		],
		keyOf: userKey,
		sections: ["contracts"],
	});
	registerRevWatch({
		collection: "community_challenge_contributions",
		keyOf: userKey,
		sections: ["community"],
	});
}
