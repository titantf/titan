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
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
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
import { keyPlanColumns } from "./key-plan-columns";
import { KEY_PLANS } from "./plus-perks";
import { useCheckout } from "./polar-checkout";
import type { CardPlan } from "./types";
import { toastError } from "./use-api-error";

/** Can keys pay for Titan+ now? Off or paused by staff: no keys at all. Not set up: staff credit them by hand. */
const takesKeys = (
	config: ReturnType<typeof useBotConfig>["data"],
	tradeUrl: string | null
): boolean =>
	config?.mode === "bot"
		? !config.ordersPaused
		: Boolean(tradeUrl && config?.mode !== "paused");

/** In place of the offer: a second subscription would be paid next to it. */
function SubscribedCard({ paymentFailed }: { paymentFailed: boolean }) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>
					{paymentFailed
						? "Your last card payment did not go through"
						: "You subscribe with card"}
				</CardTitle>
				<CardDescription>
					{paymentFailed
						? "Your subscription is still open. Update your card in Billing to keep Titan+, or cancel it there before you start a new one."
						: "Titan+ renews every month until you cancel. See your next payment, or cancel, in Billing."}
				</CardDescription>
			</CardHeader>
			<CardFooter>
				<Button
					nativeButton={false}
					render={<Link href="/billing" />}
					variant="plus"
				>
					<CreditCardIcon />
					Open billing
				</Button>
			</CardFooter>
		</Card>
	);
}

export function SubscribeCard({
	available,
	paymentFailed,
	plan,
	renewing,
	tradeUrl,
}: {
	available: boolean;
	/** Subscribed by card, but the last renewal was refused. */
	paymentFailed: boolean;
	/** Missing when Polar did not tell the price: the payment page shows it. */
	plan?: CardPlan | null;
	/** Pays by card already. */
	renewing: boolean;
	tradeUrl: string | null;
}) {
	const { data: me } = useMe();
	// Only the card payment is 18+, never Titan+ itself (#1753): a player who
	// said they are under 18 gets the key payment as the way to buy it.
	const minor = useIsMinor();
	const keys = takesKeys(useBotConfig().data, tradeUrl);
	const checkout = useCheckout();
	if (renewing || paymentFailed) {
		return <SubscribedCard paymentFailed={paymentFailed} />;
	}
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
					<li>
						Paying by card is for players aged 18 and older.
						{keys ? " Paying with TF2 keys is open to everyone." : null}
					</li>
				</ul>
			</CardContent>
			<CardFooter className="flex-wrap gap-2">
				{me && !minor ? (
					<Button
						busy={checkout.pending}
						disabled={!available}
						onClick={() => checkout.start("titan-plus")}
						variant="plus"
					>
						{checkout.pending ? <Spinner /> : <CreditCardIcon />}
						{available ? "Subscribe with card" : "Unavailable right now"}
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
				{keys ? (
					<Button
						nativeButton={false}
						render={<Link href="/bank/exchange?pay=keys&get=plus" />}
						variant={minor ? "plus" : "outline"}
					>
						<KeyRoundIcon />
						Pay with keys
					</Button>
				) : null}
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
	if (!takesKeys(config, tradeUrl)) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Pay with TF2 keys</CardTitle>
					<CardDescription>
						{config?.ordersPaused
							? "Trades are paused right now. Please don't send any items."
							: "This site does not take TF2 keys right now."}{" "}
						The other tabs show the ways to get Titan+.
					</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	const plans = config?.mode === "bot" ? config.plans : KEY_PLANS;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Pay with TF2 keys</CardTitle>
				<CardDescription>
					Trade Mann Co. Supply Crate Keys for Titan+ in the Bank.{" "}
					{config?.botOffersOff === "off"
						? "You send the keys in a Steam trade offer."
						: "The bot can send you the Steam offer, or you send it yourself."}
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className={cn("grid gap-2", keyPlanColumns(plans.length))}>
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
					render={<Link href="/bank/exchange?pay=keys&get=plus" />}
				>
					<KeyRoundIcon />
					Pay with keys
				</Button>
			</CardFooter>
		</Card>
	);
}

/** The claim button: lifetime Titan+ has nothing to gain, the server refuses it. */
function trialLabel(taken: boolean, lifetime: boolean): string {
	if (taken) {
		return "Already claimed";
	}
	return lifetime ? "You have lifetime Titan+" : "Claim free trial";
}

export function TrialCard({
	claimed,
	groupUrl,
	lifetime,
}: {
	claimed: boolean;
	groupUrl: string;
	lifetime: boolean;
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	const moment = usePurchaseMoment();
	const claimButton = useRef<HTMLElement | null>(null);
	const claim = useMutation({
		mutationFn: () =>
			api.post<{ plusUntil: string }>("/api/commerce/plus/trial"),
		onError: (e) => toastError(e),
		onSuccess: () => {
			moment.celebrate({
				big: true,
				from: claimButton.current,
				label: "Welcome to Titan+",
				stamp: "Claimed",
			});
			toast.success(
				"You have successfully claimed this offer. Welcome to Titan+, good luck and have fun!"
			);
			invalidate();
		},
	});
	// Taken now: the page only knows it once it has loaded again.
	const taken = claimed || claim.isSuccess;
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
						busy={claim.isPending}
						disabled={taken || lifetime}
						onClick={(e) => {
							claimButton.current = e.currentTarget;
							claim.mutate();
						}}
						variant="plus"
					>
						{trialLabel(taken, lifetime)}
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
