"use client";

// Ways to get Titan+ on the plus page: the Polar subscription, TF2 keys (paid
// in the Bank), and the free trial.
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useMutation } from "@tanstack/react-query";
import { CreditCardIcon, KeyRoundIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { useIsMinor } from "@/components/age/use-minor";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { CardArt } from "@/components/site/card-art";
import { useBotConfig } from "@/components/tradebot/panel/use-bot-config";
import { itemArt } from "@/components/tradebot/panel/view";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";
import { cardPrice } from "./format";
import { useInvalidateCommerce } from "./hooks";
import { KEY_PLANS } from "./plus-perks";
import { startCheckout } from "./polar-checkout";
import type { CardPlan } from "./types";
import { toastError } from "./use-api-error";

export function SubscribeCard({
	available,
	plan,
}: {
	available: boolean;
	/** Missing when Polar did not tell the price: the payment page shows it. */
	plan?: CardPlan | null;
}) {
	const { data: me } = useMe();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Subscribe with card</CardTitle>
				<CardDescription>
					A monthly subscription for perks in game and on the website. Titan+ is
					on as soon as the payment clears.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-2">
				<p className="font-semibold text-lg tabular-nums">
					{plan ? cardPrice(plan) : "Paid every month"}
				</p>
				<ul className="list-disc space-y-1 pl-4 text-muted-foreground text-sm">
					<li>
						It renews every month until you cancel. You see the full price, with
						any tax, before you pay.
					</li>
					<li>
						Cancel any time in Billing with Manage or cancel. You keep Titan+
						until the end of the month you paid for.
					</li>
				</ul>
			</CardContent>
			<CardFooter className="gap-2">
				{me && !minor ? (
					<Button
						disabled={!available}
						onClick={() => startCheckout("titan-plus")}
						variant="plus"
					>
						<CreditCardIcon />
						{available ? "Subscribe" : "Unavailable right now"}
					</Button>
				) : null}
				{me ? null : (
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/plus")} />}
						variant="plus"
					>
						Sign in to subscribe
					</Button>
				)}
				<Button
					nativeButton={false}
					render={<Link href="/billing" />}
					variant="outline"
				>
					Billing
				</Button>
			</CardFooter>
		</Card>
	);
}

/**
 * Keys tab of /plus: the prices, and the way to "Pay by trade" on /bank, the
 * one place where the site takes items.
 */
export function KeysCard({ tradeUrl }: { tradeUrl: string | null }) {
	const config = useBotConfig().data;
	const bot = config?.mode === "bot";
	// Paused: no keys at all. Not set up: staff credit them by hand.
	if (!(bot || (tradeUrl && config?.mode !== "paused"))) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Pay with TF2 keys</CardTitle>
					<CardDescription>
						This site does not take TF2 keys right now. The other tabs show the
						ways to get Titan+.
					</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	const plans = bot ? config.plans : KEY_PLANS;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Pay with TF2 keys</CardTitle>
				<CardDescription>
					Trade Mann Co. Supply Crate Keys for Titan+ in the Bank.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className="grid gap-2 sm:grid-cols-3">
					{plans.map((plan) => (
						<li
							className="group flex items-center gap-3 rounded-lg bg-tint p-3 sm:flex-col sm:items-start"
							key={plan.months}
						>
							<CardArt size="sm" src={itemArt("keys", plan.keys)} />
							<div>
								<p className="font-semibold text-lg">
									{countLabel(plan.months, "month")}
								</p>
								<p className="text-muted-foreground text-sm">
									{countLabel(plan.keys, "key")}
								</p>
							</div>
						</li>
					))}
				</ul>
			</CardContent>
			<CardFooter>
				<Button
					nativeButton={false}
					render={<Link href="/bank?tab=trade&want=plus" />}
				>
					<KeyRoundIcon />
					Pay with keys
				</Button>
			</CardFooter>
		</Card>
	);
}

export function TrialCard({
	claimed,
	groupUrl,
}: {
	claimed: boolean;
	groupUrl: string;
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	const moment = usePurchaseMoment();
	const claimButton = useRef<HTMLElement | null>(null);
	const claim = useMutation({
		mutationFn: () =>
			api.post<{ plusUntil: string }>("/api/commerce/plus/trial"),
		onError: (e) => toastError(e),
		onSuccess: async () => {
			moment.celebrate({
				big: true,
				from: claimButton.current,
				label: "Welcome to Titan+",
				stamp: "Claimed",
			});
			toast.success(
				"You have successfully claimed this offer. Welcome to Titan+, good luck and have fun!"
			);
			await invalidate();
		},
	});
	return (
		<Card size="sm">
			{moment.layer}
			<CardHeader>
				<CardTitle>7-day free trial</CardTitle>
				<CardDescription>
					To qualify, all you have to do is join our Steam group (your Steam
					profile must be public). One trial per account.
				</CardDescription>
			</CardHeader>
			<CardFooter className="gap-2">
				<Button
					nativeButton={false}
					render={
						<a href={groupUrl} rel="noopener noreferrer" target="_blank" />
					}
					variant="outline"
				>
					Join Steam group
				</Button>
				{me ? (
					<Button
						disabled={claimed || claim.isPending}
						onClick={(e) => {
							claimButton.current = e.currentTarget;
							claim.mutate();
						}}
						variant="plus"
					>
						{claimed ? "Already claimed" : "Claim free trial"}
					</Button>
				) : (
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/plus")} />}
						variant="plus"
					>
						Sign in to claim
					</Button>
				)}
			</CardFooter>
		</Card>
	);
}
