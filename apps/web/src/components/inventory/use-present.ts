"use client";

// Wrapping and unwrapping an item in its own window (#1778). The window stays
// open: once wrapped it shows the present and what to do next, once unwrapped
// what was inside. The server decides and saves it in one step
// (apps/server/src/services/inventory/gift-wrap.ts).
import {
	type GiftWrapResult,
	type ItemWrapView,
	PRESENT_NAME,
} from "@hype/contracts/gift-wrap";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { unwrapDelay } from "@/components/birthday/gifts/wraps";
import { useT } from "@/i18n/provider";
import { announce, moveFocus, prefersReducedMotion } from "@/lib/a11y";
import { api } from "@/lib/api-client";

import { useActionError, useInvalidateInventory } from "./hooks";
import type { InspectResult } from "./types";
import { inspectKey } from "./use-inspect";

/** The present was just wrapped, is being unwrapped, or neither. */
export type PresentPhase = "still" | "wrapped" | "opening";

/** The window's title: focus goes there when its buttons change. */
export const ITEM_TITLE = { "data-item-title": "", tabIndex: -1 } as const;
const TITLE = "[data-item-title]";

/** Not to a button: a key still held from "Hold to wrap" would press it. */
function focusTitle() {
	if (document.querySelector(TITLE)) {
		moveFocus(TITLE);
	}
}

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** Your own present, until the server's answer for it is read again. */
const wrappedNow = (): ItemWrapView => ({
	at: new Date().toISOString(),
	by: null,
	self: true,
});

/** Wrap and unwrap the copy with this inventory id. */
export function usePresent(id: string) {
	const t = useT();
	const [phase, setPhase] = useState<PresentPhase>("still");
	const queryClient = useQueryClient();
	const invalidate = useInvalidateInventory();
	const failed = useActionError();
	const wrap = useMutation({
		mutationFn: () =>
			api.post<GiftWrapResult>(`/api/inventory/items/${id}/wrap`),
		onError: failed,
		onSuccess: () => {
			setPhase("wrapped");
			queryClient.setQueryData<InspectResult>(
				inspectKey(id),
				(shown) =>
					shown && { ...shown, item: { ...shown.item, wrap: wrappedNow() } }
			);
			announce(
				t("Wrapped. It is now {gift} in your inventory.", {
					gift: PRESENT_NAME,
				})
			);
			focusTitle();
			invalidate();
		},
	});
	const unwrap = useMutation({
		mutationFn: async () => {
			const [result] = await Promise.all([
				api.post<GiftWrapResult>(`/api/inventory/items/${id}/unwrap`),
				wait(unwrapDelay(prefersReducedMotion())),
			]);
			return result;
		},
		onError: (error) => {
			setPhase("still");
			failed(error);
		},
		onMutate: () => setPhase("opening"),
		onSuccess: async ({ message }) => {
			// The open box stays until the item inside has been read.
			await invalidate();
			setPhase("still");
			announce(message);
			focusTitle();
		},
	});
	return {
		phase,
		unwrap: () => unwrap.mutate(),
		/** `onWrapped` runs only while the window it was held in is still open. */
		wrap: (onWrapped?: (result: GiftWrapResult) => void) =>
			wrap.mutate(undefined, {
				onSuccess: (result) => onWrapped?.(result),
			}),
		wrapping: wrap.isPending,
	};
}
export type PresentControls = ReturnType<typeof usePresent>;
