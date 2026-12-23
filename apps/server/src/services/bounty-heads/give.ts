// Gives a hunter the head of a bounty claim (#52). A claim gives it in its
// own transaction (services/game/casino/bounty.ts); the heads claimed before
// the item existed are given once by scripts/backfill-bounty-heads.ts. The
// claim's event id is unique on the copies, so a claim gives one head ever.
import type { mongoose } from "@hype/db";

import { createCopies } from "../inventory/item-gateway";
import type { CauseServer, ItemRef } from "../inventory/item-history";
import type { Owner } from "../inventory/items";
import { bountyHeadItemId } from "./item";
import type { NewBountyHead } from "./view";

type ObjectId = mongoose.Types.ObjectId;

/** One head for `hunter`, inside the caller's transaction. */
export async function giveBountyHead(
	hunter: Owner,
	head: NewBountyHead,
	session: mongoose.ClientSession,
	from: { ref?: ItemRef; server?: CauseServer | null } = {}
): Promise<ObjectId | undefined> {
	const itemId = await bountyHeadItemId(session);
	const [ids] = await createCopies(
		[{ bountyHead: head, itemId, owner: hunter, quantity: 1 }],
		{ activity: "bounty", feed: false, origin: "reward", ...from },
		session
	);
	return ids?.[0];
}
