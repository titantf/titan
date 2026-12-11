"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import type { TradebotConfig } from "../types";
import { KeyCard } from "./key-card";
import { KeyOrderPanel } from "./key-order-panel";
import { intakeState } from "./view";

const CONFIG_KEY = ["tradebot", "config"] as const;

/**
 * /plus, Keys tab: pay Titan+ with TF2 keys through the trade bot.
 * Renders `fallback` (the legacy manual instructions) only when the bot was
 * never configured; never on a config error or while the operator paused
 * key payments (an open order stays visible then).
 */
export function KeyPaymentFlow({
	fallback,
	firstTimeOffer = false,
	lifetime = false,
}: {
	fallback?: ReactNode;
	/** The first subscription gets a bonus month (shown before paying). */
	firstTimeOffer?: boolean;
	/** Lifetime Titan+: keys would buy nothing. */
	lifetime?: boolean;
}) {
	const { data: me, isPending: mePending } = useMe();
	const config = useQuery({
		queryFn: () => api.get<TradebotConfig>("/api/tradebot/config"),
		queryKey: CONFIG_KEY,
		staleTime: 60_000,
	});

	if (config.isPending || mePending) {
		return <Skeleton className="h-64 w-full" />;
	}
	if (config.isError || !config.data) {
		return (
			<KeyCard
				description="Could not load key payments. Do not send keys until this page shows your order."
				footer={
					<Button onClick={() => config.refetch()} variant="outline">
						Try again
					</Button>
				}
				title="Pay with TF2 keys"
			/>
		);
	}
	if (config.data.mode === "manual") {
		return <>{fallback ?? null}</>;
	}
	if (!me) {
		return (
			<KeyCard
				description="Sign in with Steam to pay for Titan Plus with Mann Co. Supply Crate Keys."
				footer={
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/plus")} />}
					>
						Sign in with Steam
					</Button>
				}
				title="Pay with TF2 keys"
			/>
		);
	}
	return (
		<KeyOrderPanel
			config={config.data}
			firstTimeOffer={firstTimeOffer}
			intake={intakeState(config.data, lifetime)}
		/>
	);
}
