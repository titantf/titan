"use client";

import type { OwnedItems } from "@hype/contracts/commerce";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";

import { useIsSample } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";

import { OWNED_KEY } from "./hooks";

/**
 * How many copies of an item the signed-in player owns; 0 signed out and
 * while the answer is on its way. Every card of a page shares one read of all
 * the player's counts (#1425).
 */
export function useOwnedCount(itemId: string | null | undefined): number {
	const sample = useIsSample();
	const { data: me } = useMe();
	const signedIn = Boolean(me) && !sample;
	const { data } = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<OwnedItems>("/api/commerce/owned"),
		queryKey: OWNED_KEY,
	});
	return signedIn && itemId ? (data?.counts[itemId] ?? 0) : 0;
}

/** "You own 3"; nothing at 0 or signed out. */
export function OwnedCount({
	itemId,
	className,
}: {
	itemId: string | null | undefined;
	className?: string;
}) {
	const count = useOwnedCount(itemId);
	return count > 0 ? (
		<span className={cn("whitespace-nowrap tabular-nums", className)}>
			You own {formatNumber(count)}
		</span>
	) : null;
}

/** The same as a chip over a card's picture. */
export function OwnedChip({
	itemId,
	className,
}: {
	itemId: string | null | undefined;
	className?: string;
}) {
	return (
		<OwnedCount
			className={cn(
				"pointer-events-none rounded-full bg-background px-2 py-0.5 font-semibold text-foreground text-xs",
				className
			)}
			itemId={itemId}
		/>
	);
}
