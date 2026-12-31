"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { CreditCardIcon } from "lucide-react";
import { useState } from "react";

import { RecipientPicker } from "@/components/commerce/recipient-picker";
import { BrandCard } from "@/components/items/brand-cards/brand-card";
import { giftSpec } from "@/components/items/brand-cards/spec";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

import { useCheckout } from "./polar-checkout";
import type { Recipient } from "./types";

/** A gift card paid with real money, for the buyer or a friend. */
export function RealMoneyGiftCard() {
	const { data: me } = useMe();
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const { pending, start } = useCheckout();
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Digital gift card</CardTitle>
				<CardDescription>
					Pay by card and get a redeemable code worth site credits. Optionally
					pick a friend and we will send them the code.
				</CardDescription>
				<CardAction className="aspect-[1000/630] w-28 sm:w-36">
					<BrandCard label="Digital gift card" spec={giftSpec(null)} />
				</CardAction>
			</CardHeader>
			<CardContent className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				{me ? (
					<RecipientPicker onChange={setRecipient} value={recipient} />
				) : (
					<div />
				)}
				{me ? (
					<Button
						busy={pending}
						onClick={() => start("giftcard", { recipientId: recipient?.id })}
					>
						<CreditCardIcon />
						Buy gift card
					</Button>
				) : (
					<Button
						nativeButton={false}
						render={<SignInLink callbackURL="/gifts" />}
					>
						Sign in to buy
					</Button>
				)}
			</CardContent>
		</Card>
	);
}
