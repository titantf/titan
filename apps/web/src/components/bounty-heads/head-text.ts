import type { BountyHead } from "@hype/contracts/bounty-head";

import { formatCredits, formatDate } from "@/lib/format";

/** "The head of <name>", for labels. */
export const headLabel = (head: Pick<BountyHead, "victim">): string =>
	`The head of ${head.victim.name}`;

/** The head's facts as the lines of the item preview card. */
export const headLines = (head: BountyHead): string[] => [
	headLabel(head),
	`Bounty: ${formatCredits(head.amountCents)}`,
	head.server
		? `Taken ${formatDate(head.claimedAt)} on ${head.server.name}`
		: `Taken ${formatDate(head.claimedAt)}`,
];
