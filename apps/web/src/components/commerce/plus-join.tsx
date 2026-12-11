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
import { CopyButton } from "@/components/core/copy-button";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";
import { useInvalidateCommerce } from "./hooks";
import { KEY_PLANS } from "./plus-perks";
import { startCheckout } from "./polar-checkout";
import { toastError } from "./use-api-error";

export function SubscribeCard({ available }: { available: boolean }) {
	const { data: me } = useMe();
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
				{me ? (
					<Button
						disabled={!available}
						onClick={() => startCheckout("titan-plus")}
					>
						<CreditCardIcon />
						{available ? "Subscribe" : "Unavailable right now"}
					</Button>
				) : (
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

export function KeysCard({ tradeUrl }: { tradeUrl: string }) {
	const { data: me } = useMe();
	const note = me ? `${me.user.steamId ?? ""} (${me.user.name})` : "";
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
								"rounded-lg border p-3",
								p.note === "Most popular" && "border-foreground"
							)}
							key={p.keys}
						>
							<p className="text-lg font-semibold">
								{p.months} month{p.months > 1 ? "s" : ""}
							</p>
							<p className="text-muted-foreground text-sm">
								{p.keys} key{p.keys > 1 ? "s" : ""}
							</p>
							{p.note ? (
								<p className="text-muted-foreground mt-1 text-xs">{p.note}</p>
							) : null}
						</div>
					))}
				</div>
				{me ? (
					<div className="bg-muted/40 flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs">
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
				label: "Welcome to Titan Plus",
				stamp: "Claimed",
			});
			toast.success(
				"You have successfully claimed this offer. Welcome to Titan Plus, good luck and have fun!"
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
