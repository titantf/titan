"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { hasActivePlus } from "@hype/contracts/plus-support";
import type { SupplyOffer } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useRef, useState } from "react";

import { OwnedCount } from "@/components/commerce/owned-count";
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import { GetCurrencyButton } from "@/components/commerce/swap/get-currency-button";
import type { Recipient } from "@/components/commerce/types";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { NAME_WRAP } from "@/components/items/item-name";
import { ItemTile } from "@/components/items/item-tile";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { SignInLink } from "@/components/site/sign-in-link";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { ApiError } from "@/lib/api-client";

import {
	arrivalAt,
	deliveryLabel,
	limitLine,
	orderBlock,
	percentOff,
} from "./format";
import { type BuyInput, useBuyOffer } from "./hooks";
import { useMomentLabels } from "./moment-label";

/** What happens to the money and the goods, in plain words. */
function Terms({
	offer,
	recipient,
	serverNow,
	balanceAfter,
}: {
	offer: SupplyOffer;
	recipient: Recipient | null;
	serverNow: string;
	balanceAfter: number | null;
}) {
	const charge = (
		<CurrencyAmount amount={offer.price} currency={offer.currency} />
	);
	const whose = recipient ? `${recipient.name}'s` : "your";
	const { moment } = useMomentLabels();
	const arrival = arrivalAt(serverNow, offer.deliveryHours);
	const off = percentOff(offer.price, offer.compareAtPrice);
	const limit = limitLine(offer);
	return (
		<ul className="space-y-2 rounded-lg bg-tint p-3 text-sm">
			<li>
				<span className="font-medium">
					You pay {charge} now
					{off !== null && offer.compareAtPrice !== null ? (
						<>
							{" "}
							instead of{" "}
							<s>
								<CurrencyAmount
									amount={offer.compareAtPrice}
									className="line-through"
									currency={offer.currency}
								/>
							</s>
							, {off}% off
						</>
					) : null}
					.
				</span>
				{balanceAfter !== null && balanceAfter >= 0 ? (
					<span className="text-muted-foreground">
						{" "}
						<CurrencyAmount amount={balanceAfter} currency={offer.currency} />{" "}
						stay in your balance.
					</span>
				) : null}
			</li>
			<li>
				<span className="font-medium">
					{deliveryLabel(offer.deliveryHours)}
				</span>
				: the goods reach {whose} inventory about{" "}
				<time dateTime={arrival}>{moment(arrival)}</time>.
			</li>
			<li>Until then you can cancel under My orders and get {charge} back.</li>
			{recipient ? (
				<li>{recipient.name} is told that you sent it when it arrives.</li>
			) : null}
			{limit === null ? null : <li>Limit: {limit}.</li>}
		</ul>
	);
}

/** The goods in the order: picture, quantity, name, quality and type. */
export function OrderLines({ offer }: { offer: Pick<SupplyOffer, "items"> }) {
	return (
		<ul className="space-y-1.5">
			{offer.items.map((line) => (
				<li className="flex items-center gap-3" key={line.id}>
					<ItemTile className="bg-tint" item={line} size={48} />
					<span className="min-w-0">
						<span className={cn(NAME_WRAP, "block font-medium text-sm")}>
							{line.quantity} × <ColouredText text={line.name} />
						</span>
						<span className="block text-muted-foreground text-xs">
							{line.quality} {itemTypeName(line.type)}
						</span>
						<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={line} />
						<OwnedCount className="block text-xs" itemId={line.id} />
					</span>
				</li>
			))}
		</ul>
	);
}

/** Me or another player; for another player, the recipient picker. */
function WhoFor({
	gift,
	onGift,
	offFeed,
	onOffFeed,
	recipient,
	onRecipient,
}: {
	gift: boolean;
	onGift: (gift: boolean) => void;
	offFeed: boolean;
	onOffFeed: (offFeed: boolean) => void;
	recipient: Recipient | null;
	onRecipient: (recipient: Recipient | null) => void;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="font-medium text-sm">Who is it for?</legend>
			<div className="flex gap-2">
				<Button
					aria-pressed={!gift}
					onClick={() => onGift(false)}
					size="sm"
					variant={gift ? "outline" : "default"}
				>
					Me
				</Button>
				<Button
					aria-pressed={gift}
					onClick={() => onGift(true)}
					size="sm"
					variant={gift ? "default" : "outline"}
				>
					Another player
				</Button>
			</div>
			{gift ? (
				<>
					<RecipientPicker onChange={onRecipient} value={recipient} />
					<OffFeedSwitch checked={offFeed} onCheckedChange={onOffFeed} />
				</>
			) : null}
		</fieldset>
	);
}

/**
 * Why this offer cannot be ordered now: the server's reason when it refused
 * the last try (409: sold out, limit reached, ended, a changed price), else
 * what the latest page says (sold out, ended, Titan+, the limit). `stopped`: the pay
 * button stays off; only a changed price may be paid again at once.
 */
function refusalOf(
	offer: SupplyOffer,
	hasPlus: boolean,
	error: unknown,
	triedOfferId: string | undefined
): { reason: string | null; stopped: boolean } {
	const refused =
		error instanceof ApiError &&
		error.status === 409 &&
		triedOfferId === offer.id
			? error
			: null;
	const block = orderBlock(offer, hasPlus);
	return {
		reason: refused?.message ?? block,
		stopped:
			block !== null || (refused !== null && refused.code !== "PRICE_CHANGED"),
	};
}

/** The viewer's balance in the offer's currency; null signed out. */
function balanceOf(
	me: { balances: { credits: number; gems: number } } | null | undefined,
	currency: SupplyOffer["currency"]
): number | null {
	if (!me) {
		return null;
	}
	return currency === "gems" ? me.balances.gems : me.balances.credits;
}

/** Order a supply offer, at most one request at a time. */
function useSingleBuy(onDone: () => void) {
	const buy = useBuyOffer(onDone);
	// A second click before the first request settles sends nothing (the
	// button turns disabled a render later; the server refuses a repeat too).
	const sending = useRef<boolean>(false);
	const pay = (input: BuyInput) => {
		if (sending.current) {
			return;
		}
		sending.current = true;
		// Free the guard on the request's own promise, not a per-call
		// `onSettled`: a successful order closes the dialog, and that resets
		// the mutation, which drops per-call callbacks. The guard then stayed
		// set, so a second order did nothing until the page reloaded (#1108).
		// Errors are toasted by useBuyOffer.
		buy
			.mutateAsync(input)
			.catch(() => undefined)
			.finally(() => {
				sending.current = false;
			});
	};
	return { buy, pay };
}

/** What the player picks here, kept while they get credits or gems. */
interface OrderChoices {
	gift: boolean;
	offFeed: boolean;
	recipient: Recipient | null;
}

/** Pays for the order; short of credits or gems it gets them first (#2057). */
function OrderButton({
	busy,
	choices,
	missing,
	offer,
	onPay,
	stopped,
}: {
	busy: boolean;
	choices: OrderChoices;
	/** What the balance is short of; 0 or less: enough. */
	missing: number;
	offer: SupplyOffer;
	onPay: () => void;
	/** The offer cannot be ordered now. */
	stopped: boolean;
}) {
	const [first] = offer.items;
	if (missing > 0 && !stopped) {
		return (
			<GetCurrencyButton
				amount={missing}
				back={first ? `/supply?item=${first.id}` : undefined}
				currency={offer.currency}
				keep={{ choices, place: `supply:${offer.id}` }}
			/>
		);
	}
	return (
		<Button
			busy={busy}
			disabled={stopped || (choices.gift && !choices.recipient)}
			onClick={onPay}
		>
			Pay <CurrencyAmount amount={offer.price} currency={offer.currency} /> and
			order
		</Button>
	);
}

export interface BuyDialogProps {
	/** Where signing in returns to. */
	callbackURL?: string;
	offer: SupplyOffer | null;
	onClose: () => void;
	/** `now` of the response that carried the offer. */
	serverNow: string;
}

/**
 * Confirmation of a supply order: what is in it, who it is for, exactly what
 * is charged and when the goods arrive. Signed-out visitors get a sign-in
 * link instead of a pay button.
 */
export function BuyDialogView({
	offer,
	serverNow,
	onClose,
	callbackURL = "/supply",
}: BuyDialogProps) {
	const { data: me } = useMe();
	const [gift, setGift] = useState(false);
	const [offFeed, setOffFeed] = useState(false);
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	useKeptChoices<OrderChoices>(
		offer ? `supply:${offer.id}` : null,
		true,
		(kept) => {
			setGift(kept.gift === true);
			setOffFeed(kept.offFeed === true);
			setRecipient(kept.recipient ?? null);
		}
	);
	const { buy, pay } = useSingleBuy(() => close());
	function close() {
		setGift(false);
		setOffFeed(false);
		setRecipient(null);
		buy.reset();
		onClose();
	}
	if (!offer) {
		return null;
	}
	const balance = balanceOf(me, offer.currency);
	const missing = balance === null ? 0 : offer.price - balance;
	const to = gift ? recipient : null;
	const [first] = offer.items;
	const charge = (
		<CurrencyAmount amount={offer.price} currency={offer.currency} />
	);
	const refusal = refusalOf(
		offer,
		hasActivePlus(me?.profile?.plusUntil),
		buy.error,
		buy.variables?.offer.id
	);
	let notice: ReactNode = refusal.reason;
	if (notice === null && missing > 0) {
		notice = (
			<>
				You have{" "}
				<CurrencyAmount amount={balance ?? 0} currency={offer.currency} />. This
				order costs {charge}.
			</>
		);
	}
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					close();
				}
			}}
			open
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle className={NAME_WRAP}>Order {offer.title}?</DialogTitle>
					<DialogDescription>
						{offer.pitch || "A supply order from Titan."}
					</DialogDescription>
				</DialogHeader>
				<OrderLines offer={offer} />
				{me ? (
					<WhoFor
						gift={gift}
						offFeed={offFeed}
						onGift={setGift}
						onOffFeed={setOffFeed}
						onRecipient={setRecipient}
						recipient={recipient}
					/>
				) : null}
				<Terms
					balanceAfter={balance === null ? null : balance - offer.price}
					offer={offer}
					recipient={to}
					serverNow={serverNow}
				/>
				{notice ? (
					<p className="font-medium text-destructive text-sm" role="alert">
						{notice}
					</p>
				) : null}
				<DialogFooter>
					{first ? (
						<ShareToFeedButton
							name={first.name}
							size="default"
							target={{ place: "supply", ref: first.id }}
							variant="ghost"
						/>
					) : null}
					<Button onClick={close} variant="outline">
						Not now
					</Button>
					{me ? (
						<OrderButton
							busy={buy.isPending}
							choices={{ gift, offFeed, recipient }}
							missing={missing}
							offer={offer}
							onPay={() =>
								pay({ offFeed: gift && offFeed, offer, recipient: to })
							}
							stopped={refusal.stopped}
						/>
					) : (
						<Button
							nativeButton={false}
							render={<SignInLink callbackURL={callbackURL} />}
						>
							Sign in to order
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
