"use client";

import {
	LIVE_TRADE_BEAT_MS,
	type LiveTradeBeatAnswer,
} from "@hype/contracts/live-trades";
import { useEffect } from "react";
import { api } from "@/lib/api-client";
import { LIVE_TRADES_API } from "./paths";
import {
	busyIn,
	isInOtherTab,
	type LastBusy,
	type OwnPresence,
	presenceOf,
} from "./presence";

/** A tab that is left waits this long: the next one may have the same table. */
const LEFT_MS = 500;

/**
 * Tells the server every few seconds that this page is still at the table and
 * what the viewer is doing, at once when that changes. When the page stops
 * (closed, no connection), the other player reads that the viewer is gone.
 * With the table open in two tabs, only the one in view reports.
 * `onRev` gets the newest revision of the table with every answer; it has to
 * stay the same function between renders.
 */
export function useBeat(
	id: string,
	open: boolean,
	onRev: (rev: number) => void
) {
	useEffect(() => {
		if (!open) {
			return;
		}
		let stopped = false;
		let busy: LastBusy | null = null;
		let told: OwnPresence | null = null;
		let left: ReturnType<typeof setTimeout> | undefined;
		// When another tab last had this table in view.
		let seenAt: number | null = null;
		const tabs =
			typeof BroadcastChannel === "undefined"
				? null
				: new BroadcastChannel(`titan-live-trade-${id}`);
		const onOtherTab = () => {
			seenAt = Date.now();
		};
		tabs?.addEventListener("message", onOtherTab);
		const send = async () => {
			if (isInOtherTab(document.hidden, seenAt, Date.now())) {
				told = null;
				return;
			}
			if (!document.hidden) {
				tabs?.postMessage("in view");
			}
			told = presenceOf(document.hidden, busy, Date.now());
			try {
				const { rev } = await api.post<LiveTradeBeatAnswer>(
					`${LIVE_TRADES_API}/${id}/beat`,
					{ presence: told }
				);
				if (!stopped) {
					onRev(rev);
				}
			} catch {
				// The next report is only seconds away.
			}
		};
		const sendWhenNew = () => {
			if (presenceOf(document.hidden, busy, Date.now()) !== told) {
				send();
			}
		};
		const onSwitch = () => {
			clearTimeout(left);
			if (document.hidden) {
				left = setTimeout(sendWhenNew, LEFT_MS);
			} else {
				sendWhenNew();
			}
		};
		const onBusy = (event: Event) => {
			const doing = busyIn(event.target);
			if (doing) {
				busy = { at: Date.now(), doing };
				sendWhenNew();
			}
		};
		send();
		const timer = setInterval(send, LIVE_TRADE_BEAT_MS);
		document.addEventListener("visibilitychange", onSwitch);
		document.addEventListener("input", onBusy);
		document.addEventListener("pointerdown", onBusy);
		return () => {
			stopped = true;
			clearInterval(timer);
			clearTimeout(left);
			tabs?.close();
			document.removeEventListener("visibilitychange", onSwitch);
			document.removeEventListener("input", onBusy);
			document.removeEventListener("pointerdown", onBusy);
		};
	}, [id, open, onRev]);
}
