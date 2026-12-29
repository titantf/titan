"use client";

import { Button } from "@hype/ui/components/button";
import {
	type InfiniteData,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { CheckCheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";
import { INVENTORY_KEY } from "./hooks";
import { seenCount, seenPages } from "./new-items-model";
import type { InventoryPage } from "./types";
import { openWindow } from "./window-steps";

const LISTS_KEY = [...INVENTORY_KEY, "items"] as const;

/**
 * Takes the "new" mark (#226) off one item, or off all (`null`): on the page
 * at once, then on the account, so other devices show it seen too.
 */
function useMarkSeen() {
	const queryClient = useQueryClient();
	const refetch = (queryKey: readonly string[]) =>
		queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
	return useMutation({
		mutationFn: (id: string | null) =>
			api.post<{ updated: number }>(
				"/api/inventory/items/seen",
				id === null ? {} : { ids: [id] }
			),
		// The marks come back; the item itself opened fine, so no error message.
		onError: () => {
			refetch(LISTS_KEY);
			refetch(ME_QUERY_KEY);
		},
		onMutate: (id) => {
			queryClient.setQueriesData<InfiniteData<InventoryPage>>(
				{ queryKey: LISTS_KEY },
				(data) => seenPages(data, id)
			);
		},
		onSuccess: ({ updated }, id) => {
			queryClient.setQueryData<Me | null>(ME_QUERY_KEY, (me) =>
				me ? { ...me, newItems: seenCount(me.newItems, updated) } : me
			);
			if (id === null) {
				refetch(LISTS_KEY);
			}
		},
	});
}

/**
 * The new items of your own inventory: how many, whether only they show, and
 * opening one, which takes its mark off. Off (0 items) where `enabled` is not.
 * `inspecting` is the item whose window is open; `asked`: the address the page
 * opened on wants only the new ones.
 */
export function useNewItems(
	enabled: boolean,
	inspecting: string | null,
	asked = false
) {
	const { data: me } = useMe();
	const { mutate } = useMarkSeen();
	const [wanted, setWanted] = useState(asked);
	const count = (enabled && me?.newItems) || 0;
	const only = wanted && count > 0;
	// An item the address opened, from a link or a notification, is seen too.
	const opened = useRef<string | null>(null);
	useEffect(() => {
		if (enabled && inspecting && opened.current !== inspecting) {
			opened.current = inspecting;
			mutate(inspecting);
		}
	}, [enabled, inspecting, mutate]);
	return {
		clear: () => {
			mutate(null);
			setWanted(false);
		},
		count,
		inspect: (id: string, unseen: boolean) => {
			opened.current = id;
			openWindow("inspect", id);
			if (unseen) {
				mutate(id);
				setWanted((on) => on && count > 1);
			}
		},
		only,
		/** What a link to the open page asks for. */
		show: setWanted,
		toggle: () => setWanted(!only),
	};
}

/** Over the grid: show only the new items, or mark them all as seen. */
export function NewItemsBar({
	items: { clear, count, only, toggle },
}: {
	items: ReturnType<typeof useNewItems>;
}) {
	const t = useT();
	if (count === 0) {
		return null;
	}
	return (
		<div className="flex items-center gap-1">
			<Button
				aria-pressed={only}
				className="rounded-full tabular-nums max-md:h-10"
				onClick={toggle}
				size="sm"
				variant={only ? "default" : "secondary"}
			>
				{t("{count} new", { count: formatNumber(count) })}
			</Button>
			<Button
				className="rounded-full max-md:h-10"
				onClick={clear}
				size="sm"
				variant="ghost"
			>
				<CheckCheckIcon />
				{t("Mark all as seen")}
			</Button>
		</div>
	);
}
