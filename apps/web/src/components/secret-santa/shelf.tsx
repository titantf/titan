"use client";

import type {
	SantaEventView,
	SantaIncomingView,
} from "@hype/contracts/secret-santa";
import Link from "next/link";
import { useShownZone } from "@/hooks/use-viewer-zone";

import { countdownText, countdownTo, stampText } from "./format";
import type { OpenedGift } from "./opening-parts";
import { OpeningStage } from "./opening-stage";
import { Parcel3D } from "./parcel-3d";
import type { SantaActions } from "./use-santa";

/** The gift as the opening shows it, once the server has opened it. */
function openedOf(incoming: SantaIncomingView): OpenedGift | null {
	if (incoming.state !== "opened") {
		return null;
	}
	return {
		card: incoming.card,
		items: incoming.items ?? [],
		paper: incoming.paper,
		santa: incoming.santa,
	};
}

/** Under the summary: where the items went. */
function InventoryNote({ incoming }: { incoming: SantaIncomingView }) {
	return (
		<p className="text-muted-foreground text-sm">
			{incoming.autoDelivered
				? "This parcel was delivered to your inventory after the open window ended."
				: "The items are in your inventory."}{" "}
			<Link
				className="rounded-sm font-semibold text-brand-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				href="/inventory"
			>
				Open inventory
			</Link>
		</p>
	);
}

/**
 * The parcel for the viewer: wrapped with a countdown until it can be
 * opened, then the opening sequence, then the summary with its sender. One
 * stage from the tap to the summary, so the request finishing does not
 * restart it.
 */
export function IncomingShelf({
	event,
	incoming,
	actions,
	now,
}: {
	event: SantaEventView;
	incoming: SantaIncomingView | null;
	actions: SantaActions;
	now: number;
}) {
	const zone = useShownZone();
	if (!incoming) {
		return (
			<p className="rounded-2xl bg-tint p-5 text-muted-foreground">
				There is no parcel for you in this event.
			</p>
		);
	}
	if (incoming.state === "opened" || incoming.canOpen) {
		const open = async (): Promise<OpenedGift | null> => {
			try {
				const state = await actions.open.mutateAsync();
				const mine = state.viewer?.incoming;
				return mine ? openedOf(mine) : null;
			} catch {
				// The site's error toast already says what went wrong.
				return null;
			}
		};
		return (
			<OpeningStage
				footer={<InventoryNote incoming={incoming} />}
				key={incoming.id}
				onOpen={open}
				opened={openedOf(incoming)}
				paper={incoming.paper}
				pending={actions.open.isPending}
				year={event.year}
			/>
		);
	}
	const left = countdownText(countdownTo(event.schedule.opensAt, now));
	return (
		<div className="sd-desk flex flex-col items-center rounded-2xl px-4 pt-6 pb-4">
			<p className="font-display font-extrabold text-2xl uppercase leading-none">
				A parcel is waiting for you
			</p>
			<p className="sd-desk-soft mt-2 max-w-sm text-center text-sm">
				From your Secret Santa. It opens on{" "}
				{stampText(event.schedule.opensAt, zone)}, in {left}.
			</p>
			<Parcel3D
				className="mt-4"
				paper={incoming.paper}
				phase="waiting"
				size={11}
			/>
		</div>
	);
}
