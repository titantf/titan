"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityName } from "@hype/contracts/quality-name";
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
import { useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { INVENTORY_PAGES } from "@/config/inventory-pages";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { ANY, withCategory } from "./category-url";
import { useActionError, useInvalidateInventory } from "./hooks";
import { createLeaving } from "./leaving-items";
import type { InventoryMode, InventoryRow } from "./types";
import { useFavourite } from "./use-favourite";

const MODES: {
	mode: InventoryMode;
	exit: string;
	hint: string;
	icon: typeof HeartIcon;
}[] = [
	{
		exit: "Exit quicksell",
		hint: "Quicksell mode: click on an item to instantly sell it back to the shop",
		icon: ShoppingCartIcon,
		mode: "sell",
	},
	{
		exit: "Exit quick delete",
		hint: "Quick delete mode: click on an item to instantly and permanently delete it. Badges, medals, bounty heads, pets, awarded titles and rewards you earned can't be deleted",
		icon: Trash2Icon,
		mode: "delete",
	},
	{
		exit: "Exit quick favourite",
		hint: "Quick favourite mode: click on an item to instantly (un)favourite it",
		icon: HeartIcon,
		mode: "favourite",
	},
	{
		exit: "Exit speed favourite",
		hint: "Speed favourite mode: similar items are grouped together; click to (un)favourite every copy. Unusual and Shiny copies are groups of their own",
		icon: ZapIcon,
		mode: "group",
	},
];

/** What a click on an item does in the quick modes. */
export function useQuickAction(mode: InventoryMode) {
	const t = useT();
	const invalidate = useInvalidateInventory();
	const failed = useActionError();
	const [leaving] = useState(createLeaving);
	const leavingIds = useSyncExternalStore(
		leaving.subscribe,
		leaving.view,
		leaving.view
	);
	const favourite = useFavourite();
	const leave = useMutation({
		mutationFn: async (row: InventoryRow) => {
			const item = qualityName(row.quality, plainText(row.name));
			if (mode === "sell") {
				const res = await api.post<{ payout: number }>(
					`/api/inventory/items/${row.id}/sell`
				);
				return t("{item} was successfully sold for {credits}.", {
					credits: formatCredits(res.payout, { unit: true }),
					item,
				});
			}
			await api.delete(`/api/inventory/items/${row.id}`);
			return t("{item} was deleted.", { item });
		},
		onError: async (error, { id }) => {
			await failed(error);
			leaving.release(id);
		},
		onSuccess: (message) => {
			toast.success(message, {
				icon: mode === "sell" ? creditsToastIcon : undefined,
			});
			// Never released: a sold or deleted item stays locked until it is
			// off the list, also while the next ones are being sold.
			return invalidate();
		},
	});
	return {
		/** Every item that is being sold or deleted, or that just was. */
		leaving: leavingIds,
		run: (row: InventoryRow) => {
			if (mode !== "sell" && mode !== "delete") {
				favourite(row, mode === "group");
			} else if (leaving.take(row.id)) {
				leave.mutate(row);
			}
		},
	};
}

/** Where a mode is, with the search and filters in use now; the category starts over. */
function useModeHref() {
	const query = withCategory(useSearchParams().toString(), ANY);
	return (mode: InventoryMode) =>
		`${INVENTORY_PAGES[mode].path}${query}` as Route;
}

/** Says which quick mode is on, with the way out. */
export function ModeAlert({ mode }: { mode: InventoryMode }) {
	const t = useT();
	const hrefOf = useModeHref();
	const activeMode = MODES.find((m) => m.mode === mode);
	const { title } = INVENTORY_PAGES[mode];
	return activeMode ? (
		<Alert className="mb-4">
			<activeMode.icon />
			<AlertTitle>{t(title)}</AlertTitle>
			<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
				{t(activeMode.hint)}
				<Button
					nativeButton={false}
					render={<Link href={hrefOf("inspect")} />}
					size="sm"
					variant="outline"
				>
					<XIcon />
					{t(activeMode.exit)}
				</Button>
			</AlertDescription>
		</Alert>
	) : null;
}

/** The buttons that switch a quick mode on and off. */
export function ModeToggles({ mode }: { mode: InventoryMode }) {
	const t = useT();
	const hrefOf = useModeHref();
	return (
		<div className="flex items-center gap-1">
			{MODES.map((m) => (
				<Tooltip key={m.mode}>
					<TooltipTrigger
						render={
							<Button
								aria-label={t(INVENTORY_PAGES[m.mode].title)}
								nativeButton={false}
								render={
									<Link href={hrefOf(mode === m.mode ? "inspect" : m.mode)} />
								}
								size="icon-sm"
								variant={mode === m.mode ? "default" : "outline"}
							/>
						}
					>
						<m.icon />
					</TooltipTrigger>
					<TooltipContent>{t(m.hint)}</TooltipContent>
				</Tooltip>
			))}
		</div>
	);
}
