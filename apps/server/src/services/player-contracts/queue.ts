// The staff queue of player contracts (/admin/progression/player-contracts):
// Pending (oldest first, the 72 hour clock runs), Live, Reported (open
// player reports, from POST /api/support/reports type "contract") and Ended.
import type {
	PlayerContractQueue,
	PlayerContractQueuePage,
} from "@hype/contracts/player-contracts";
import { PLAYER_CONTRACT_QUEUES } from "@hype/contracts/player-contracts";
import {
	PlayerContractModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import type { PlayerContractDoc } from "./dto";
import { toLedger, toSummaries } from "./dto";

const PAGE = 25;
const OBJECT_ID = /^[a-f\d]{24}$/iu;
const ENDED = ["ended", "cancelled", "rejected", "taken_down"] as const;

/** Open report tickets per player contract id. */
async function openReports(): Promise<Map<string, number>> {
	const rows = await SupportTicketModel.aggregate<{ _id: string; n: number }>([
		{
			$match: {
				"ref.type": "contract",
				status: { $ne: TICKET_STATUS.closed },
			},
		},
		{ $group: { _id: "$ref.id", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

function filterOf(tab: PlayerContractQueue, reported: string[]) {
	switch (tab) {
		case "pending":
			return { status: "pending" as const };
		case "live":
			return { status: "live" as const };
		case "reported":
			return { _id: { $in: reported } };
		default:
			return { status: { $in: [...ENDED] } };
	}
}

const SORT = {
	ended: { closedAt: -1, _id: -1 },
	live: { publishedAt: -1, _id: -1 },
	pending: { createdAt: 1, _id: 1 },
	reported: { createdAt: -1, _id: -1 },
} as const;

export async function playerContractQueue(
	tab: PlayerContractQueue,
	page: number,
	now = new Date()
): Promise<PlayerContractQueuePage> {
	const reports = await openReports();
	const reported = [...reports.keys()].filter((id) => OBJECT_ID.test(id));
	const counts = Object.fromEntries(
		await Promise.all(
			PLAYER_CONTRACT_QUEUES.map(
				async (t) =>
					[
						t,
						await PlayerContractModel.countDocuments(filterOf(t, reported)),
					] as const
			)
		)
	) as Record<PlayerContractQueue, number>;
	const pages = Math.max(1, Math.ceil(counts[tab] / PAGE));
	const current = Math.min(page, pages);
	const docs = await PlayerContractModel.find(filterOf(tab, reported))
		.sort(SORT[tab])
		.skip((current - 1) * PAGE)
		.limit(PAGE)
		.lean<PlayerContractDoc[]>();
	const summaries = await toSummaries(docs, now);
	return {
		counts,
		items: summaries.map((s, i) => {
			const pc = docs[i] as PlayerContractDoc;
			return {
				...s,
				ledger: toLedger(pc),
				reports: reports.get(s.id) ?? 0,
				review: pc.review?.reviewedAt
					? {
							reason: pc.review.reason ?? "",
							reviewedAt: pc.review.reviewedAt.toISOString(),
							reviewer: pc.review.reviewerName ?? "",
						}
					: null,
			};
		}),
		page: current,
		pages,
	};
}
