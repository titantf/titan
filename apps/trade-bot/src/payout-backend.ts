// What withdrawals need from the backend (faked in tests, served by ./backend).

/** One item of the bot: this asset and no look-alike. */
export interface PayoutItem {
	assetId: string;
	/** Steam's market_hash_name, as the bot reported it (./stock). */
	name: string;
}

/**
 * One approved withdrawal to this account: this much Refined Metal, or (then
 * `refined` is 0) exactly these items.
 */
export interface PayoutOrder {
	items?: PayoutItem[];
	/** Text of the offer; also how it is found again after a crash. */
	message: string;
	orderId: string;
	refined: number;
	/** When the player ordered it: no offer for it can be older. */
	since: string;
	steamId: string;
	/** Access token of the player's trade link (empty for an open payout). */
	token: string;
}

export interface OpenPayout extends PayoutOrder {
	/**
	 * The server knows that the player accepted, and Steam has not finished the
	 * trade. Missing: a server from before this, which is told nothing.
	 */
	accepted?: boolean;
	/** The player was told that the offer waits for them. */
	active: boolean;
	claimedAt: string | null;
	state: "sending" | "sent";
	tradeOfferId: string | null;
}

/** An offer that pays no withdrawal and must not stay open. */
export interface LeftoverOffer
	extends Pick<
		PayoutOrder,
		"items" | "message" | "orderId" | "refined" | "steamId"
	> {
	tradeOfferId: string;
}

/** An offer that exists on Steam, until the backend has it. */
export interface UnrecordedOffer {
	assetIds: string[];
	payout: PayoutOrder;
	/** It waits for a confirmation on the phone: staff hear once it is recorded. */
	pending: boolean;
	tradeOfferId: string;
}

/** Items held for withdrawals that are not sent yet: never used as payment. */
interface Reserved {
	reservedAssetIds: string[];
}

export interface OpenPayouts extends Reserved {
	payouts: OpenPayout[];
}

export interface ClaimedPayout extends Reserved {
	payout: PayoutOrder | null;
}

/** The server's word on a withdrawal; `refused` only about a sent offer. */
export interface PayoutAnswer {
	ready: boolean;
	refused?: boolean;
}

/** Withdrawals the bot sends (nothing is handed out while the server's switch is off). */
export interface PayoutBackend {
	/** The player accepted, and the trade has no end yet. `held`: Steam holds it. */
	acceptedPayout: (input: {
		held: boolean;
		orderId: string;
		tradeOfferId: string;
	}) => Promise<void>;
	claimPayout: () => Promise<ClaimedPayout>;
	leftoverOffers: () => Promise<LeftoverOffer[]>;
	openPayouts: () => Promise<OpenPayouts>;
	payoutActive: (input: {
		orderId: string;
		tradeOfferId: string;
	}) => Promise<void>;
	/** Asked right before the offer is made: false = do not send. */
	payoutReady: (input: { orderId: string }) => Promise<boolean>;
	/** Asked while the sent offer waits: true = take it back. */
	payoutRefused: (input: {
		orderId: string;
		tradeOfferId: string;
	}) => Promise<boolean>;
	payoutSent: (input: {
		assetIds: string[];
		orderId: string;
		tradeOfferId: string;
	}) => Promise<void>;
	/** `offerIds`: offers that exist for it but do not pay it. */
	releasePayout: (input: {
		offerIds?: string[];
		orderId: string;
		reason: string;
	}) => Promise<void>;
	settlePayout: (
		input: { orderId: string; tradeOfferId: string } & (
			| { result: "delivered"; tradeId: string; tradeStatus: number }
			| { reason: string; result: "failed" }
		)
	) => Promise<void>;
}

/** A withdrawal that was delivered, due for another look at its trade. */
export interface DeliveredPayout {
	orderId: string;
	tradeOfferId: string;
}

/** The later looks at delivered withdrawals (./payout-verify). */
export interface DeliveredBackend {
	deliveredPayouts: () => Promise<DeliveredPayout[]>;
	verifyPayout: (input: {
		/** ETradeOfferState, when Steam gave it. */
		offerState?: number | undefined;
		orderId: string;
		tradeOfferId: string;
		/** ETradeStatus. */
		tradeStatus: number;
	}) => Promise<{ reversed: boolean }>;
}

/** Where the bot reports what it can send. */
export interface StockBackend {
	reportStock: (items: PayoutItem[]) => Promise<void>;
}
