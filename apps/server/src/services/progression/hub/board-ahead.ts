// The rows behind the board of the contracts hub (./hub-runs.ts), read together
// where the request starts, for the contracts of the last request
// (../../../lib/read-ahead.ts). One after the other they were three waits: the
// offers, their contracts, and what those pay (#3182). Everything here is the
// same for every player, and requests of the same moment share the rows: do not
// change them.
import { readAhead } from "../../../lib/read-ahead";
import { templateRows } from "../../game/challenges-contracts/contract-info";
import {
	contractRewardRows,
	contractRows,
	metaRows,
} from "../../game/challenges-contracts/contract-rows";
import { rewardItemRows } from "../../game/challenges-contracts/rewards";
import { playerJobRows } from "../../player-contracts/job-rows";
import { creditsItemRows } from "../../player-contracts/rewards";
import { campaignRows } from "./hub-card-data";
import { moduleRows } from "./hub-tasks";

const byId = (row: { _id: unknown }) => String(row._id);
const byContract = (row: { contractId?: unknown }) => String(row.contractId);

const campaigns = readAhead(campaignRows, byId);
const contracts = readAhead(
	// Only what staff left on is on the board.
	(ids) => contractRows(ids, undefined, true),
	byId
);
const jobCredits = readAhead(creditsItemRows, (row) => String(row.legacyId));
const itemsAhead = () => readAhead((ids) => rewardItemRows(ids), byId);
const jobItems = itemsAhead();
const jobs = readAhead(playerJobRows, byContract);
const metas = readAhead((ids) => metaRows(ids), byContract);
const modules = readAhead(moduleRows, byId);
const rewardItems = itemsAhead();
const rewards = readAhead(contractRewardRows, byContract);
const tasks = readAhead(templateRows, byContract);

/** Starts every read; each gives its rows once their ids are known. */
export const startBoardRows = () => ({
	campaigns: campaigns(),
	contracts: contracts(),
	jobPay: { credits: jobCredits(), items: jobItems() },
	jobs: jobs(),
	metas: metas(),
	modules: modules(),
	rewards: { items: rewardItems(), rows: rewards() },
	tasks: tasks(),
});

export type BoardRows = ReturnType<typeof startBoardRows>;
