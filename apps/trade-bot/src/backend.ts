// Signed client for the backend bot API (/api/tradebot/bot/*).
import type {
	DonationBackend,
	DonationDecision,
	DonationOffer,
	PendingDonation,
} from "./donation-backend";
import type { OrderOfferBackend } from "./order-offer-backend";
import { OrderOfferClient } from "./order-offer-client";
import type {
	ClaimedPayout,
	DeliveredBackend,
	DeliveredPayout,
	LeftoverOffer,
	OpenPayouts,
	PayoutAnswer,
	PayoutBackend,
	PayoutItem,
	StockBackend,
} from "./payout-backend";
import { signedHeaders } from "./signing";
import type { BotItem } from "./validator";

export type MatchResult =
	| {
			ok: true;
			order: {
				code: string;
				/** How many of `give` pay the order. */
				count: number;
				expiresAt: string;
				give: BotItem;
				id: string;
				status: string;
				steamId: string;
				tradeOfferId: string | null;
				userId: string;
			};
	  }
	/** orderId: set when the code's order exists and belongs to the partner (decline feedback). */
	| { ok: false; orderId?: string; reason: string };

export type OfferRecordState =
	| "claimed"
	| "fulfilled"
	| "declined"
	| "held"
	| "released";

export interface OfferRecord {
	orderId: string | null;
	reason: string;
	state: OfferRecordState;
	tradeOfferId: string;
}

export interface UnfulfilledOrder {
	acceptedAt: string | null;
	count: number;
	give: BotItem;
	id: string;
	/** held = offer held for manual review; staff may accept it on Steam. */
	status: "accepted" | "held";
	steamId: string;
	tradeOfferId: string;
}

export interface DeclinePayload {
	/** First order code found in the message (lets the backend tell the payer). */
	code?: string;
	itemsToGive?: number;
	itemsToReceive?: number;
	orderId?: string;
	partner: string;
	reason: string;
	state?: "declined" | "held";
	tradeOfferId: string;
}

export interface DeclineResult {
	recorded: boolean;
	/** "declined" for a requested hold = the order could not be held: decline the offer. */
	state?: "declined" | "held";
}

export interface FulfilPayload {
	/** New (post-trade) asset ids of the received items. */
	assetIds: string[];
	/** What every one of them is. */
	item: BotItem;
	/** ETradeOfferState (the processor always sends it); the backend only pays Accepted (3). */
	offerState?: number | undefined;
	orderId: string;
	receivedAt: string;
	tradeId: string;
	tradeOfferId: string;
	/** ETradeStatus; the backend only accepts Complete (3). */
	tradeStatus: number;
}

/** A fulfilled trade's state now (post-fulfil verification). */
export interface VerifyPayload {
	/** ETradeOfferState: InvalidItems, Countered or Canceled after accept is a reversal. */
	offerState?: number | undefined;
	tradeOfferId: string;
	/** ETradeStatus: a rollback status is a reversal. */
	tradeStatus: number;
}

export interface PaymentToVerify {
	/** null = a donation. */
	orderId: string | null;
	receivedAt: string;
	tradeOfferId: string;
}

/** What the offer processor needs from the backend (faked in tests). */
export interface Backend extends DonationBackend {
	claim: (input: {
		orderId: string;
		partner: string;
		tradeOfferId: string;
	}) => Promise<{ status: string }>;
	declined: (input: DeclinePayload) => Promise<DeclineResult>;
	fulfil: (input: FulfilPayload) => Promise<{ duplicate: boolean }>;
	/** The accepted offer is InEscrow on Steam: tell the player (no payment until Complete). */
	markEscrow?: (input: {
		days?: number | undefined;
		orderId: string;
		tradeOfferId: string;
	}) => Promise<{ marked: boolean }>;
	match: (partner: string, code: string) => Promise<MatchResult>;
	offer: (tradeOfferId: string) => Promise<OfferRecord | null>;
	/** Payments due for a trade-status re-check, or those behind one withdrawal. */
	paymentsToVerify: (orderId?: string) => Promise<PaymentToVerify[]>;
	release: (input: {
		orderId: string;
		reason: string;
		tradeOfferId: string;
	}) => Promise<void>;
	unfulfilled: () => Promise<UnfulfilledOrder[]>;
	verifyPayment: (input: VerifyPayload) => Promise<{ reversed: boolean }>;
}

export interface HeartbeatPayload {
	healthy: boolean;
	instanceId: string;
	inventoryKeys: number | null;
	/** The bot can send the trade offer for an order itself. */
	orderOffers: boolean;
	paused: boolean;
}

/** Single-instance lease + liveness (POST /bot/heartbeat). */
export interface LeaseBackend {
	heartbeat: (input: HeartbeatPayload) => Promise<{ leaseTtlMs: number }>;
	releaseLease: (instanceId: string) => Promise<void>;
}

export class BackendError extends Error {
	readonly status: number;
	readonly code: string;
	/** Network errors, timeouts, 5xx and 429 are worth retrying. */
	readonly retryable: boolean;
	constructor(
		status: number,
		code: string,
		message: string,
		options: { cause?: unknown } = {}
	) {
		super(message, { cause: options.cause });
		this.name = "BackendError";
		this.status = status;
		this.code = code;
		this.retryable = status === 0 || status === 429 || status >= 500;
	}
}

/** Transport failure (DNS, TLS, timeout, connection reset). */
const networkError = (cause: unknown): BackendError =>
	new BackendError(
		0,
		"NETWORK",
		`backend unreachable: ${(cause as Error).name}`,
		{ cause }
	);

export const isRetryable = (error: unknown): boolean =>
	error instanceof BackendError ? error.retryable : true;

export interface BackendClientOptions {
	baseUrl: string;
	fetch?: typeof fetch;
	hmacSecret: string;
	now?: () => number;
	timeoutMs?: number;
	token: string;
}

/** A server from before item withdrawals does not list reserved items. */
type Answer<T extends { reservedAssetIds: string[] }> = Omit<
	T,
	"reservedAssetIds"
> &
	Partial<Pick<T, "reservedAssetIds">>;

const PREFIX = "/api/tradebot/bot";
const TRAILING_SLASHES = /\/+$/;

export class BackendClient
	implements
		Backend,
		DeliveredBackend,
		LeaseBackend,
		PayoutBackend,
		StockBackend
{
	private readonly baseUrl: string;
	private readonly fetchImpl: typeof fetch;
	private readonly now: () => number;
	private readonly timeoutMs: number;
	private readonly token: string;
	private readonly hmacSecret: string;
	readonly orderOffers: OrderOfferBackend = new OrderOfferClient(
		(method, path, payload) => this.request(method, path, payload)
	);

	constructor(options: BackendClientOptions) {
		this.baseUrl = options.baseUrl.replace(TRAILING_SLASHES, "");
		this.fetchImpl = options.fetch ?? fetch;
		this.now = options.now ?? Date.now;
		this.timeoutMs = options.timeoutMs ?? 15_000;
		this.token = options.token;
		this.hmacSecret = options.hmacSecret;
	}

	private async request<T>(
		method: "GET" | "POST",
		path: string,
		payload?: unknown
	): Promise<T> {
		const fullPath = `${new URL(this.baseUrl).pathname.replace(TRAILING_SLASHES, "")}${PREFIX}${path}`;
		const body = payload === undefined ? "" : JSON.stringify(payload);
		const headers = signedHeaders({
			body,
			hmacSecret: this.hmacSecret,
			method,
			now: this.now(),
			path: fullPath,
			token: this.token,
		});
		let res: Response;
		try {
			res = await this.fetchImpl(`${new URL(this.baseUrl).origin}${fullPath}`, {
				body: method === "GET" ? undefined : body,
				headers: {
					...headers,
					accept: "application/json",
					...(method === "GET" ? {} : { "content-type": "application/json" }),
				},
				method,
				redirect: "error",
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch (error) {
			throw networkError(error);
		}
		const text = await res.text();
		let json: unknown = null;
		try {
			json = text ? JSON.parse(text) : null;
		} catch {
			json = null;
		}
		if (!res.ok) {
			const err = (
				json as { error?: { code?: string; message?: string } } | null
			)?.error;
			throw new BackendError(
				res.status,
				err?.code ?? `HTTP_${res.status}`,
				err?.message ?? res.statusText
			);
		}
		return json as T;
	}

	match(partner: string, code: string): Promise<MatchResult> {
		const qs = new URLSearchParams({ code, partner }).toString();
		return this.request("GET", `/orders/match?${qs}`);
	}

	claim(input: { orderId: string; partner: string; tradeOfferId: string }) {
		return this.request<{ status: string }>("POST", "/orders/claim", input);
	}

	async release(input: {
		orderId: string;
		reason: string;
		tradeOfferId: string;
	}): Promise<void> {
		await this.request("POST", "/orders/release", input);
	}

	fulfil(input: FulfilPayload) {
		return this.request<{ duplicate: boolean }>("POST", "/fulfil", input);
	}

	declined(input: DeclinePayload): Promise<DeclineResult> {
		return this.request<DeclineResult>("POST", "/declined", input);
	}

	async paymentsToVerify(orderId?: string): Promise<PaymentToVerify[]> {
		const res = await this.request<{ payments: PaymentToVerify[] }>(
			"GET",
			orderId ? `/payouts/${orderId}/payments` : "/payments/verify"
		);
		return res.payments;
	}

	verifyPayment(input: VerifyPayload) {
		return this.request<{ reversed: boolean }>(
			"POST",
			"/payments/verify",
			input
		);
	}

	markEscrow(input: {
		days?: number | undefined;
		orderId: string;
		tradeOfferId: string;
	}) {
		return this.request<{ marked: boolean }>("POST", "/trades/escrow", input);
	}

	heartbeat(input: HeartbeatPayload) {
		return this.request<{ leaseTtlMs: number }>("POST", "/heartbeat", input);
	}

	async releaseLease(instanceId: string): Promise<void> {
		await this.request("POST", "/heartbeat/release", { instanceId });
	}

	async offer(tradeOfferId: string): Promise<OfferRecord | null> {
		const res = await this.request<{ offer: OfferRecord | null }>(
			"GET",
			`/offers/${encodeURIComponent(tradeOfferId)}`
		);
		return res.offer;
	}

	async unfulfilled(): Promise<UnfulfilledOrder[]> {
		const res = await this.request<{ orders: UnfulfilledOrder[] }>(
			"GET",
			"/orders/unfulfilled"
		);
		return res.orders;
	}

	/* ------------------------------ donations ------------------------------ */

	decideDonation(input: DonationOffer): Promise<DonationDecision> {
		return this.request("POST", "/donations/decide", input);
	}

	completeDonation(input: {
		receivedAt: string;
		tradeId: string;
		tradeOfferId: string;
		tradeStatus: number;
	}) {
		return this.request<{ duplicate: boolean }>(
			"POST",
			"/donations/complete",
			input
		);
	}

	releaseDonation(input: { reason: string; tradeOfferId: string }) {
		return this.request<{ released: boolean }>(
			"POST",
			"/donations/release",
			input
		);
	}

	async pendingDonations(): Promise<PendingDonation[]> {
		const res = await this.request<{ donations: PendingDonation[] }>(
			"GET",
			"/donations/pending"
		);
		return res.donations;
	}

	/* ----------------------------- withdrawals ----------------------------- */

	// `items` tells the server that this bot can send items, not only metal: it
	// hands an item withdrawal to no other bot. An older server ignores it.

	async openPayouts(): Promise<OpenPayouts> {
		const res = await this.request<Answer<OpenPayouts>>(
			"GET",
			"/payouts/open?items=1"
		);
		return {
			payouts: res.payouts,
			reservedAssetIds: res.reservedAssetIds ?? [],
		};
	}

	async leftoverOffers(): Promise<LeftoverOffer[]> {
		const res = await this.request<{ offers: LeftoverOffer[] }>(
			"GET",
			"/payouts/leftovers?items=1"
		);
		return res.offers;
	}

	private askPayout(input: { orderId: string; tradeOfferId?: string }) {
		return this.request<PayoutAnswer>("POST", "/payouts/ready", input);
	}

	async payoutReady(input: { orderId: string }): Promise<boolean> {
		return (await this.askPayout(input)).ready;
	}

	async payoutRefused(
		input: Parameters<PayoutBackend["payoutRefused"]>[0]
	): Promise<boolean> {
		return (await this.askPayout(input)).refused === true;
	}

	async claimPayout(): Promise<ClaimedPayout> {
		const res = await this.request<Answer<ClaimedPayout>>(
			"POST",
			"/payouts/claim",
			{ items: true }
		);
		return {
			payout: res.payout,
			reservedAssetIds: res.reservedAssetIds ?? [],
		};
	}

	async reportStock(items: PayoutItem[]): Promise<void> {
		await this.request("POST", "/stock", { items });
	}

	async payoutSent(input: {
		assetIds: string[];
		orderId: string;
		tradeOfferId: string;
	}): Promise<void> {
		await this.request("POST", "/payouts/sent", input);
	}

	async payoutActive(input: {
		orderId: string;
		tradeOfferId: string;
	}): Promise<void> {
		await this.request("POST", "/payouts/active", input);
	}

	async acceptedPayout(
		input: Parameters<PayoutBackend["acceptedPayout"]>[0]
	): Promise<void> {
		await this.request("POST", "/payouts/accepted", input);
	}

	async settlePayout(
		input: Parameters<PayoutBackend["settlePayout"]>[0]
	): Promise<void> {
		await this.request("POST", "/payouts/settle", input);
	}

	async releasePayout(
		input: Parameters<PayoutBackend["releasePayout"]>[0]
	): Promise<void> {
		await this.request("POST", "/payouts/release", input);
	}

	async deliveredPayouts(): Promise<DeliveredPayout[]> {
		const res = await this.request<{ payouts: DeliveredPayout[] }>(
			"GET",
			"/payouts/delivered"
		);
		return res.payouts;
	}

	verifyPayout(input: Parameters<DeliveredBackend["verifyPayout"]>[0]) {
		return this.request<{ reversed: boolean }>(
			"POST",
			"/payouts/verify",
			input
		);
	}
}
