"use client";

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
import { useState } from "react";
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import type { Recipient } from "@/components/commerce/types";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useMe } from "@/hooks/use-me";
import { formatDateTime } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { chargeLabel, hoursLabel, utcLabel } from "./format";
import { useBuyOffer } from "./hooks";

const HOUR = 3_600_000;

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
	const charge = chargeLabel(offer.currency, offer.price);
	const whose = recipient ? `${recipient.name}'s` : "your";
	const arrival = new Date(
		Date.parse(serverNow) + offer.deliveryHours * HOUR
	).toISOString();
	return (
		<ul className="space-y-2 rounded-lg bg-tint p-3 text-sm">
			<li>
				<span className="font-medium">You pay {charge} now.</span>
				{balanceAfter !== null && balanceAfter >= 0 ? (
					<span className="text-muted-foreground">
						{" "}
						{chargeLabel(offer.currency, balanceAfter)} stay in your balance.
					</span>
				) : null}
			</li>
			{offer.deliveryHours === 0 ? (
				<li>
					The goods go into {whose} inventory at once. This order cannot be
					cancelled.
				</li>
			) : (
				<>
					<li>
						The goods arrive in {whose} inventory in{" "}
						{hoursLabel(offer.deliveryHours)}: about{" "}
						<time dateTime={arrival} title={utcLabel(arrival)}>
							{formatDateTime(arrival)}
						</time>
						.
					</li>
					<li>
						Until then you can cancel under My orders and get {charge} back.
					</li>
				</>
			)}
			{recipient ? (
				<li>{recipient.name} is told that you sent it when it arrives.</li>
			) : null}
		</ul>
	);
}

/** The goods in the order: picture, quantity, name, quality and type. */
function OrderLines({ offer }: { offer: SupplyOffer }) {
	return (
		<ul className="space-y-1.5">
			{offer.items.map((line) => (
				<li className="flex items-center gap-3" key={line.id}>
					<span
						className="item-frame flex size-12 shrink-0 items-center justify-center bg-tint"
						{...itemFrame(line.quality)}
					>
						<ItemImg
							alt=""
							className="p-1.5"
							iconClassName="size-5"
							image={line.image}
							preview={fromBasic(line)}
							quality={line.quality}
							size={48}
						/>
					</span>
					<span className="min-w-0">
						<span className="block truncate font-medium text-sm">
							{line.quantity} × <ColouredText text={line.name} />
						</span>
						<span className="block text-muted-foreground text-xs">
							{line.quality} {line.type}
						</span>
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
	recipient,
	onRecipient,
}: {
	gift: boolean;
	onGift: (gift: boolean) => void;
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
				<RecipientPicker onChange={onRecipient} value={recipient} />
			) : null}
		</fieldset>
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
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const close = () => {
		setGift(false);
		setRecipient(null);
		onClose();
	};
	const buy = useBuyOffer(close);
	if (!offer) {
		return null;
	}
	let balance: number | null = null;
	if (me) {
		balance =
			offer.currency === "gems" ? me.balances.gems : me.balances.credits;
	}
	const affordable = balance !== null && balance >= offer.price;
	const to = gift ? recipient : null;
	const charge = chargeLabel(offer.currency, offer.price);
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
					<DialogTitle>Order {offer.title}?</DialogTitle>
					<DialogDescription>
						{offer.pitch || "A supply order from Titan."}
					</DialogDescription>
				</DialogHeader>
				<OrderLines offer={offer} />
				{me ? (
					<WhoFor
						gift={gift}
						onGift={setGift}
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
				{me && !affordable ? (
					<p className="text-destructive text-sm" role="alert">
						You have {chargeLabel(offer.currency, balance ?? 0)}. This order
						costs {charge}.
					</p>
				) : null}
				<DialogFooter>
					<Button onClick={close} variant="outline">
						Not now
					</Button>
					{me ? (
						<Button
							disabled={!affordable || buy.isPending || (gift && !recipient)}
							onClick={() => buy.mutate({ offer, recipient: to })}
						>
							{affordable
								? `Pay ${charge} and order`
								: `Not enough ${offer.currency}`}
						</Button>
					) : (
						<Button
							nativeButton={false}
							render={<a href={steamSignInUrl(callbackURL)} />}
						>
							Sign in to order
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
