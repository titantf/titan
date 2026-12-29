// What donations need from the backend (faked in tests, served by ./backend).
import type { BotItem } from "./validator";

/** An offer that names no order, as the backend wants to see it. */
export interface DonationOffer {
	items: { assetId: string; kind: BotItem | "other"; name: string }[];
	message: string;
	partner: string;
	/** When it was made on Steam, if known: it may have waited while the bot was away. */
	sentAt?: string;
	tradeOfferId: string;
}

export interface DonationDecision {
	/** "done" = recorded earlier, nothing left to do. */
	action: "accept" | "decline" | "done";
	reason?: string;
}

export interface PendingDonation {
	createdAt: string;
	partner: string;
	tradeOfferId: string;
}

/** Gifts: the backend decides and keeps the record. */
export interface DonationBackend {
	completeDonation: (input: {
		receivedAt: string;
		tradeId: string;
		tradeOfferId: string;
		tradeStatus: number;
	}) => Promise<{ duplicate: boolean }>;
	decideDonation: (input: DonationOffer) => Promise<DonationDecision>;
	pendingDonations: () => Promise<PendingDonation[]>;
	releaseDonation: (input: {
		reason: string;
		tradeOfferId: string;
	}) => Promise<{ released: boolean }>;
}
