// The kinds of bulk jobs the server works off in groups. Lottery and safe are
// one transaction of their own route and only leave a finished job behind
// (./record.ts).
import type { BulkKind } from "@hype/contracts/bulk-jobs";

import { cardsHandler } from "./cards";
import { chestsHandler } from "./chests";
import { collectionHandler } from "./collection";
import { contractsHandler } from "./contracts";
import { eggsHandler } from "./eggs";
import { petFeedHandler } from "./pet-feed";
import { petSellHandler } from "./pet-sell";
import { takeoutHandler } from "./takeout";
import type { BulkHandler } from "./types";

const HANDLERS: Partial<Record<BulkKind, BulkHandler>> = {
	cards: cardsHandler,
	chests: chestsHandler,
	collection: collectionHandler,
	contracts: contractsHandler,
	eggs: eggsHandler,
	feed: petFeedHandler,
	sell: petSellHandler,
	takeout: takeoutHandler,
};

export const handlerOf = (kind: BulkKind): BulkHandler | undefined =>
	HANDLERS[kind];
