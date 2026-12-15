"use client";

// Ways to get Titan+ on the plus page: the Polar subscription, TF2 keys
// through the trade bot, and the free trial.
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CreditCardIcon, KeyRoundIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { useIsMinor } from "@/components/age/use-minor";
import { CopyButton } from "@/components/core/copy-button";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { CardArt } from "@/components/site/card-art";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";
import { useInvalidateCommerce } from "./hooks";
import { KEY_PLANS } from "./plus-perks";
import { startCheckout } from "./polar-checkout";
import { toastError } from "./use-api-error";

/** Mann Co. Supply Crate Keys, heaped by plan size (public/art/tf2). */
const KEY_ART: Record<number, string> = {
	1: "/art/tf2/crate-key.webp",
	3: "/art/tf2/key-pile-3.webp",
	10: "/art/tf2/key-pile-10.webp",
};

export function SubscribeCard({ available }: { available: boolean }) {
	const { data: me } = useMe();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Subscribe with card</CardTitle>
				<CardDescription>
					Monthly subscription through our payment partner. Titan+ is applied to
					your account automatically as soon as the payment clears. No Steam ID
					in payment notes needed anymore. Manage or cancel any time from
					Billing.
				</CardDescription>
			</CardHeader>
			<CardFooter className="gap-2">
				{me && !minor ? (
					<Button
						disabled={!available}
						onClick={() => startCheckout("titan-plus")}
					>
						<CreditCardIcon />
						{available ? "Subscribe" : "Unavailable right now"}
					</Button>
				) : null}
				{me ? null : (
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/plus")} />}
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
 * Manual key payment through the site's Steam trade link. With no link
 * (SITE_TRADE_URL unset) keys are not taken by hand: the card says so and
 * points at the other tabs instead of showing a trade button.
 */
export function KeysCard({ tradeUrl }: { tradeUrl: string | null }) {
	const { data: me } = useMe();
	const note = me ? `${me.user.steamId ?? ""} (${me.user.name})` : "";
	if (!tradeUrl) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Pay with TF2 keys</CardTitle>
					<CardDescription>
						This site does not take TF2 keys by hand. Subscribe on the Subscribe
						tab, or start a free trial.
					</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Pay with TF2 keys</CardTitle>
				<CardDescription>
					Send Mann Co. Supply Crate Keys through a Steam trade offer. Only TF2
					keys are accepted; your subscription is credited manually.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="grid gap-2 sm:grid-cols-3">
					{KEY_PLANS.map((p) => (
						<div
							className={cn(
								"group flex items-center gap-3 rounded-lg bg-tint p-3 sm:flex-col sm:items-start",
								p.note === "Most popular" && "bg-tint-strong"
							)}
							key={p.keys}
						>
							<CardArt size="sm" src={KEY_ART[p.keys] ?? KEY_ART[1]} />
							<div>
								<p className="font-semibold text-lg">
									{p.months} month{p.months > 1 ? "s" : ""}
								</p>
								<p className="text-muted-foreground text-sm">
									{p.keys} key{p.keys > 1 ? "s" : ""}
								</p>
								{p.note ? (
									<p className="mt-1 text-muted-foreground text-xs">{p.note}</p>
								) : null}
							</div>
						</div>
					))}
				</div>
				{me ? (
					<div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs">
						<span className="min-w-0 flex-1 truncate">{note}</span>
						<CopyButton
							label="Copy trade message"
							size="icon-xs"
							value={note}
						/>
					</div>
				) : null}
				<p className="text-muted-foreground text-xs">
					Put your SteamID64 and name in the trade offer message so we can
					credit your account.
				</p>
			</CardContent>
			<CardFooter>
				<Button
					nativeButton={false}
					render={
						<a href={tradeUrl} rel="noopener noreferrer" target="_blank" />
					}
				>
					<KeyRoundIcon />
					Send trade offer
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
					>
						{claimed ? "Already claimed" : "Claim free trial"}
					</Button>
				) : (
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/plus")} />}
					>
						Sign in to claim
					</Button>
				)}
			</CardFooter>
		</Card>
	);
}
