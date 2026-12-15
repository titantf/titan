"use client";

import { hasActivePlus, PLUS_SUPPORT } from "@hype/contracts/plus-support";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { useMe } from "@/hooks/use-me";

/** Signed-in with an active Titan+? `undefined` while the session loads. */
export function usePlusActive(): boolean | undefined {
	const me = useMe();
	if (me.isPending) {
		return undefined;
	}
	return hasActivePlus(me.data?.profile?.plusUntil);
}

/**
 * The quiet Titan+ line (packages/contracts plus-support.ts): titan.tf is paid
 * for by Titan+ subscriptions, not donations. Subscribers read a thank-you
 * instead. Nothing renders until the session is known, so a subscriber never
 * sees the upsell flash.
 */
export function PlusSupportLine({ className }: { className?: string }) {
	const active = usePlusActive();
	if (active === undefined) {
		return null;
	}
	if (active) {
		return (
			<p className={className} data-plus-support="thanks">
				{PLUS_SUPPORT.thanks}
			</p>
		);
	}
	return (
		<p className={className} data-plus-support="upsell">
			{PLUS_SUPPORT.lead}{" "}
			<Link
				className={cn(
					"whitespace-nowrap rounded-sm font-semibold text-foreground underline underline-offset-2 outline-none",
					"transition-colors hover:text-brand focus-visible:ring-2 focus-visible:ring-ring"
				)}
				href={PLUS_SUPPORT.href}
				prefetch={false}
			>
				{PLUS_SUPPORT.cta}
			</Link>{" "}
			{PLUS_SUPPORT.rest}
		</p>
	);
}
