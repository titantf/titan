// biome-ignore-all lint/style/noExcessiveClassesPerFile: the wallet's two error classes live beside the ledger code that throws them

import type { ClientSession, Types } from "mongoose";
import type { Currency } from "../models/core";
import {
	CURRENCY_FIELDS,
	LedgerEntryModel,
	ProfileModel,
} from "../models/core";
import { withTransaction } from "./tx";

export { CURRENCY_FIELDS, type Currency } from "../models/core";

/** Better Auth user id (string) or ObjectId. Wallet ops address the Profile by `userId`. */
export type UserIdLike = string | Types.ObjectId;

export interface WalletRef {
	id?: string | Types.ObjectId;
	type: string;
}

export interface WalletOptions {
	meta?: Record<string, unknown>;
	/** Machine-readable reason, e.g. "shop.purchase", "coinflip.win". Required. */
	reason: string;
	/** What caused the change (stored as LedgerEntry.refType / refId). */
	ref?: WalletRef;
	/** Join an existing transaction. Without it the op runs in its own transaction. */
	session?: ClientSession | null;
}

export type Balances = Record<Currency, number>;

export class InsufficientFunds extends Error {
	readonly code = "INSUFFICIENT_FUNDS";
	readonly currency: Currency;
	readonly required: number;
	constructor(currency: Currency, required: number) {
		super(`Insufficient ${currency}: ${required} required`);
		this.name = "InsufficientFunds";
		this.currency = currency;
		this.required = required;
	}
}

export class WalletError extends Error {
	readonly code: "PROFILE_NOT_FOUND" | "INVALID_AMOUNT" | "INVALID_CURRENCY";
	constructor(code: WalletError["code"], message: string) {
		super(message);
		this.name = "WalletError";
		this.code = code;
	}
}

export const isCurrency = (value: unknown): value is Currency =>
	typeof value === "string" &&
	(CURRENCY_FIELDS as readonly string[]).includes(value);

function assertAmount(amount: number): void {
	if (!Number.isSafeInteger(amount) || amount <= 0) {
		throw new WalletError(
			"INVALID_AMOUNT",
			`Amount must be a positive integer, got ${amount}`
		);
	}
}

function assertCurrency(currency: string): asserts currency is Currency {
	if (!isCurrency(currency)) {
		throw new WalletError("INVALID_CURRENCY", `Unknown currency ${currency}`);
	}
}

/** Credits are stored in cents. 12.34 → 1234. */
export const toCents = (dollars: number): number => Math.round(dollars * 100);
/** 1234 → "12.34" */
export const formatCredits = (cents: number): string =>
	(cents / 100).toFixed(2);

/** One applied balance change, as reported to the wallet observer. */
export interface WalletChange {
	balanceAfter: number;
	currency: Currency;
	delta: number;
	reason: string;
	refId?: string;
	refType?: string;
	userId: string;
}

export type WalletObserver = (changes: WalletChange[]) => void;

let walletObserver: WalletObserver | null = null;

/**
 * Register the observer of applied wallet changes (the server records them on
 * the request's wide event as `economy`). It runs after the ledger rows are
 * written, inside the transaction, so a retried transaction reports again;
 * it must be synchronous and must not throw (errors are swallowed).
 */
export function setWalletObserver(observer: WalletObserver | null): void {
	walletObserver = observer;
}

function reportChanges(changes: WalletChange[]): void {
	if (!walletObserver || changes.length === 0) {
		return;
	}
	try {
		walletObserver(changes);
	} catch {
		// Observability must never fail a wallet operation.
	}
}

/**
 * Atomically apply several deltas (possibly across currencies) to ONE profile.
 * Negative deltas are guarded with `$gte` so balances never go below zero;
 * throws `InsufficientFunds` (for the first currency that is short) otherwise.
 * Appends one LedgerEntry per non-zero delta. Returns balances after the op.
 */
export async function applyDeltas(
	userId: UserIdLike,
	deltas: Partial<Record<Currency, number>>,
	options: WalletOptions
): Promise<Balances> {
	const entries = Object.entries(deltas).filter(([, v]) => v !== 0) as [
		Currency,
		number,
	][];
	for (const [currency, delta] of entries) {
		assertCurrency(currency);
		assertAmount(Math.abs(delta));
	}
	return await withTransaction(
		async (session) => {
			const filter: Record<string, unknown> = { userId };
			const inc: Record<string, number> = {};
			for (const [currency, delta] of entries) {
				inc[currency] = delta;
				if (delta < 0) {
					filter[currency] = { $gte: -delta };
				}
			}
			const projection = Object.fromEntries(CURRENCY_FIELDS.map((c) => [c, 1]));
			const updated = entries.length
				? await ProfileModel.findOneAndUpdate(
						filter,
						{ $inc: inc },
						{ projection, returnDocument: "after", session }
					).lean<Partial<Balances>>()
				: await ProfileModel.findOne({ userId }, projection, {
						session,
					}).lean<Partial<Balances>>();
			if (!updated) {
				const current = await ProfileModel.findOne({ userId }, projection, {
					session,
				}).lean<Partial<Balances>>();
				if (!current) {
					throw new WalletError(
						"PROFILE_NOT_FOUND",
						`No profile for user ${String(userId)}`
					);
				}
				const short = entries.find(
					([cur, d]) => d < 0 && (current[cur] ?? 0) < -d
				);
				const [shortCurrency, shortDelta] = short ??
					entries[0] ?? ["credits", 0];
				throw new InsufficientFunds(shortCurrency, -shortDelta);
			}
			const balances = Object.fromEntries(
				CURRENCY_FIELDS.map((c) => [c, updated[c] ?? 0])
			) as Balances;
			if (entries.length) {
				await LedgerEntryModel.insertMany(
					entries.map(([currency, delta]) => ({
						balanceAfter: balances[currency],
						currency,
						delta,
						meta: options.meta,
						reason: options.reason,
						refId: options.ref?.id ? String(options.ref.id) : undefined,
						refType: options.ref?.type,
						userId,
					})),
					{ session }
				);
				reportChanges(
					entries.map(([currency, delta]) => ({
						balanceAfter: balances[currency],
						currency,
						delta,
						reason: options.reason,
						refId: options.ref?.id ? String(options.ref.id) : undefined,
						refType: options.ref?.type,
						userId: String(userId),
					}))
				);
			}
			return balances;
		},
		{ session: options.session }
	);
}

/** Remove `amount` of `currency`. Throws InsufficientFunds. Returns the new balance. */
export async function debit(
	userId: UserIdLike,
	currency: Currency,
	amount: number,
	options: WalletOptions
): Promise<number> {
	assertAmount(amount);
	const balances = await applyDeltas(userId, { [currency]: -amount }, options);
	return balances[currency];
}

/** Add `amount` of `currency`. Returns the new balance. */
export async function credit(
	userId: UserIdLike,
	currency: Currency,
	amount: number,
	options: WalletOptions
): Promise<number> {
	assertAmount(amount);
	const balances = await applyDeltas(userId, { [currency]: amount }, options);
	return balances[currency];
}

/** Move `amount` from one user to another in a single transaction. */
export async function transfer(
	fromUserId: UserIdLike,
	toUserId: UserIdLike,
	currency: Currency,
	amount: number,
	options: WalletOptions
): Promise<{ from: number; to: number }> {
	assertAmount(amount);
	if (String(fromUserId) === String(toUserId)) {
		throw new WalletError("INVALID_AMOUNT", "Cannot transfer to yourself");
	}
	return await withTransaction(
		async (session) => {
			const opts = { ...options, session };
			const from = await debit(fromUserId, currency, amount, {
				...opts,
				meta: { ...options.meta, to: String(toUserId) },
			});
			const to = await credit(toUserId, currency, amount, {
				...opts,
				meta: { ...options.meta, from: String(fromUserId) },
			});
			return { from, to };
		},
		{ session: options.session }
	);
}

/** Read balances (no lock). */
export async function getBalances(
	userId: UserIdLike,
	session?: ClientSession | null
): Promise<Balances | null> {
	const projection = Object.fromEntries(CURRENCY_FIELDS.map((c) => [c, 1]));
	const doc = await ProfileModel.findOne({ userId }, projection, {
		session,
	}).lean<Partial<Balances>>();
	if (!doc) {
		return null;
	}
	return Object.fromEntries(
		CURRENCY_FIELDS.map((c) => [c, doc[c] ?? 0])
	) as Balances;
}
