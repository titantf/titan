// Fakes for withdrawals: the server's payout queue and the bot's Steam account.
import { BackendError } from "../src/backend";
import type {
	OpenPayout,
	PayoutBackend,
	PayoutOrder,
} from "../src/payout-backend";
import type { PayoutSteam, SentOffer } from "../src/steam-payouts";
import { type OfferItem, OfferState, TradeStatus } from "../src/validator";
import { metals, PARTNER } from "./fixtures";

type State = "approved" | "returned" | "review" | "sending" | "sent" | "done";
interface Row extends PayoutOrder {
	accepted: boolean;
	active: boolean;
	claimedAt: string | null;
	offerIds: string[];
	reason: string;
	state: State;
	tradeOfferId: string | null;
}

/** Mirrors the server's payouts.ts: one claim at a time, each step once. */
export class FakePayoutBackend implements PayoutBackend {
	rows: Row[] = [];
	calls: string[] = [];
	/** Set: every call fails with it. */
	outage: BackendError | null = null;
	/** Set: the backend refuses the sent offer with it. */
	sentRefusal: BackendError | null = null;
	/** The server's switch, read right before an offer is made: empty is off. */
	readyStates = new Set<State>(["sending"]);
	/** The server wants offers that wait for the player taken back. */
	refuseSent = false;
	/** Held for other withdrawals, as each answer lists them. */
	reserved = { claim: [] as string[], open: [] as string[] };
	/** Asset ids the bot reported as sent, by order. */
	readonly sentAssets = new Map<string, string[]>();
	now = () => Date.now();

	add(over: Partial<Row> = {}): Row {
		const n = this.rows.length + 1;
		const row: Row = {
			accepted: false,
			active: false,
			claimedAt: null,
			message: `titan.tf withdrawal ${n}`,
			offerIds: [],
			orderId: `order${n}`,
			reason: "",
			refined: 3,
			since: new Date(this.now() - 3_600_000).toISOString(),
			state: "approved",
			steamId: PARTNER,
			token: "tok_1234",
			tradeOfferId: null,
			...over,
		};
		this.rows.push(row);
		return row;
	}

	private call(name: string): void {
		this.calls.push(name);
		if (this.outage) {
			throw this.outage;
		}
	}

	private find(orderId: string): Row {
		const row = this.rows.find((r) => r.orderId === orderId);
		if (!row) {
			throw new BackendError(404, "NOT_FOUND", "no");
		}
		return row;
	}

	private handOut(row: Row): OpenPayout {
		return { ...row, state: row.state as OpenPayout["state"] };
	}

	async claimPayout() {
		await this.call("claim");
		const row = this.rows.find((r) => r.state === "approved");
		const reservedAssetIds = this.reserved.claim;
		if (!row || this.rows.some((r) => r.state === "sending")) {
			return { payout: null, reservedAssetIds };
		}
		row.state = "sending";
		row.claimedAt = new Date(this.now()).toISOString();
		return { payout: this.handOut(row), reservedAssetIds };
	}

	async openPayouts() {
		await this.call("open");
		return {
			payouts: this.rows
				.filter((r) => r.state === "sending" || r.state === "sent")
				.map((r) => this.handOut(r)),
			reservedAssetIds: this.reserved.open,
		};
	}

	async payoutReady(input: { orderId: string }) {
		await this.call("ready");
		return this.readyStates.has(this.find(input.orderId).state);
	}

	async payoutRefused() {
		await this.call("refused");
		return this.refuseSent;
	}

	async leftoverOffers() {
		await this.call("leftovers");
		return this.rows.flatMap((r) =>
			r.offerIds
				.filter((id) => id !== r.tradeOfferId)
				.map((tradeOfferId) => ({
					...(r.items ? { items: r.items } : {}),
					message: r.message,
					orderId: r.orderId,
					refined: r.refined,
					steamId: r.steamId,
					tradeOfferId,
				}))
		);
	}

	async payoutSent(input: {
		assetIds: string[];
		orderId: string;
		tradeOfferId: string;
	}) {
		await this.call("sent");
		const row = this.find(input.orderId);
		if (this.sentRefusal) {
			throw this.sentRefusal;
		}
		if (
			row.tradeOfferId === input.tradeOfferId &&
			(row.state === "sent" || row.state === "done")
		) {
			return;
		}
		if (row.state !== "sending") {
			throw new BackendError(409, "PAYOUT_NOT_OPEN", "no");
		}
		const wanted = row.items?.map((i) => i.assetId).join();
		if (wanted !== undefined && wanted !== input.assetIds.join()) {
			throw new BackendError(409, "PAYOUT_MISMATCH", "no");
		}
		this.sentAssets.set(row.orderId, input.assetIds);
		row.state = "sent";
		row.tradeOfferId = input.tradeOfferId;
	}

	async payoutActive(input: { orderId: string }) {
		await this.call("active");
		this.find(input.orderId).active = true;
	}

	async acceptedPayout(input: { held: boolean; orderId: string }) {
		await this.call(`accepted:${input.held ? "held" : "open"}`);
		this.find(input.orderId).accepted = !input.held;
	}

	async settlePayout(input: {
		orderId: string;
		reason?: string;
		result: "delivered" | "failed";
	}) {
		await this.call(`settle:${input.result}`);
		const row = this.find(input.orderId);
		row.state = input.result === "delivered" ? "done" : "returned";
		row.reason = input.reason ?? "";
	}

	async releasePayout(input: {
		offerIds?: string[];
		orderId: string;
		reason: string;
	}) {
		await this.call(`release:${input.reason}`);
		const row = this.find(input.orderId);
		row.offerIds = [...new Set([...row.offerIds, ...(input.offerIds ?? [])])];
		if (row.state !== "sending" && row.state !== "sent") {
			return; // closed or taken back: only the offers are kept
		}
		row.state = input.reason === "ESCROW" ? "returned" : "review";
		row.reason = input.reason;
	}
}

export class FakePayoutSteam implements PayoutSteam {
	metal = metals(10);
	/** Everything else in the backpack. */
	other: OfferItem[] = [];
	offers = new Map<string, SentOffer>();
	escrow = { me: 0, them: 0 };
	sends = 0;
	/** "lost": the offer exists, but Steam's answer never came. "failed": it does not. */
	sendMode: "failed" | "lost" | "ok" = "ok";
	tradeStatus: number = TradeStatus.Complete;
	/** Set: Steam shows no trade behind an accepted offer. */
	exchangeError: Error | null = null;
	inventoryError: Error | null = null;
	/** Set: Steam does not cancel anything. */
	cancelError: Error | null = null;
	cancels = 0;
	now = () => Date.now();

	private read(offerId: string): SentOffer {
		const offer = this.offers.get(offerId);
		if (!offer) {
			throw new Error("no offer");
		}
		return offer;
	}

	async cancelSentOffer(offerId: string) {
		await Promise.resolve();
		this.cancels += 1;
		if (this.cancelError) {
			throw this.cancelError;
		}
		this.read(offerId).state = OfferState.Canceled;
	}

	escrowDays() {
		return Promise.resolve(this.escrow);
	}

	findSent(message: string, since: number) {
		return Promise.resolve(
			[...this.offers.values()].filter(
				(o) => o.message === message && (o.createdAt ?? 0) >= since
			)
		);
	}

	freeItems() {
		return this.inventoryError
			? Promise.reject(this.inventoryError)
			: Promise.resolve([...this.metal, ...this.other]);
	}

	async sendItems(input: Parameters<PayoutSteam["sendItems"]>[0]) {
		this.sends += 1;
		await Promise.resolve();
		if (this.sendMode === "failed") {
			throw new Error("Steam said no");
		}
		const id = String(9_000_000_000 + this.sends);
		this.offers.set(id, {
			createdAt: this.now(),
			id,
			itemsToGive: [...this.metal, ...this.other].filter((i) =>
				input.assetIds.includes(i.assetid)
			),
			itemsToReceive: 0,
			message: input.message,
			partner: input.steamId,
			state: OfferState.CreatedNeedsConfirmation,
		});
		if (this.sendMode === "lost") {
			throw new Error("send timed out");
		}
		return { offerId: id, status: "pending" as const };
	}

	async sentExchange() {
		await Promise.resolve();
		if (this.exchangeError) {
			throw this.exchangeError;
		}
		return { status: this.tradeStatus, tradeId: "77" };
	}

	async sentOffer(offerId: string) {
		await Promise.resolve();
		return this.read(offerId);
	}
}
