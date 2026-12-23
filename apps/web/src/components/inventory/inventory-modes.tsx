"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useMutation } from "@tanstack/react-query";
import {
	HeartIcon,
	ShoppingCartIcon,
	Trash2Icon,
	XIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { toastError, useInvalidateInventory } from "./hooks";
import type { InventoryMode, InventoryRow } from "./types";

const MODES: {
	mode: InventoryMode;
	label: string;
	hint: string;
	icon: typeof HeartIcon;
}[] = [
	{
		hint: "Quicksell mode: click on an item to instantly sell it back to the shop",
		icon: ShoppingCartIcon,
		label: "Quicksell",
		mode: "sell",
	},
	{
		hint: "Quick delete mode: click on an item to instantly and permanently delete it. Badges, medals and bounty heads can't be deleted",
		icon: Trash2Icon,
		label: "Quick delete",
		mode: "delete",
	},
	{
		hint: "Quick favourite mode: click on an item to instantly (un)favourite it",
		icon: HeartIcon,
		label: "Quick favourite",
		mode: "favourite",
	},
	{
		hint: "Speed favourite mode: similar items are grouped together; click to (un)favourite every copy",
		icon: ZapIcon,
		label: "Speed favourite",
		mode: "group",
	},
];

/** What a click on an item does in the quick modes. */
export function useQuickAction(mode: InventoryMode) {
	const invalidate = useInvalidateInventory();
	return useMutation({
		mutationFn: async (row: InventoryRow) => {
			if (mode === "sell") {
				const res = await api.post<{ payout: number }>(
					`/api/inventory/items/${row.id}/sell`
				);
				return `${row.quality} ${plainText(row.name)} was successfully sold for ${formatCredits(res.payout)}.`;
			}
			if (mode === "delete") {
				await api.delete(`/api/inventory/items/${row.id}`);
				return `${row.quality} ${plainText(row.name)} was deleted.`;
			}
			if (mode === "group") {
				await api.post("/api/inventory/items/favourite", {
					favourite: !row.favourite,
					itemId: row.itemId,
				});
			} else {
				await api.post(`/api/inventory/items/${row.id}/favourite`, {
					favourite: !row.favourite,
				});
			}
			return `${row.quality} ${plainText(row.name)} ${row.favourite ? "unfavourited" : "favourited"}.`;
		},
		onError: toastError,
		onSuccess: async (message) => {
			toast.success(message, {
				icon: mode === "sell" ? creditsToastIcon : undefined,
			});
			await invalidate();
		},
	});
}

/** Says which quick mode is on, with the way out. */
export function ModeAlert({ mode }: { mode: InventoryMode }) {
	const activeMode = MODES.find((m) => m.mode === mode);
	return activeMode ? (
		<Alert className="mb-4">
			<activeMode.icon />
			<AlertTitle>{activeMode.label}</AlertTitle>
			<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
				{activeMode.hint}
				<Button
					nativeButton={false}
					render={<Link href="/inventory" />}
					size="sm"
					variant="outline"
				>
					<XIcon />
					Exit {activeMode.label.toLowerCase()}
				</Button>
			</AlertDescription>
		</Alert>
	) : null;
}

/** The buttons that switch a quick mode on and off. */
export function ModeToggles({ mode }: { mode: InventoryMode }) {
	return (
		<div className="flex items-center gap-1">
			{MODES.map((m) => (
				<Tooltip key={m.mode}>
					<TooltipTrigger
						render={
							<Button
								aria-label={m.label}
								nativeButton={false}
								render={
									<Link
										href={
											(mode === m.mode
												? "/inventory"
												: `/inventory?mode=${m.mode}`) as Route
										}
									/>
								}
								size="icon-sm"
								variant={mode === m.mode ? "default" : "outline"}
							/>
						}
					>
						<m.icon />
					</TooltipTrigger>
					<TooltipContent>{m.hint}</TooltipContent>
				</Tooltip>
			))}
		</div>
	);
}
