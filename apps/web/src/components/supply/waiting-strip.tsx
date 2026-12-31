"use client";

import type { SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { TruckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { countLabel } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { TimeLeft } from "./time-left";

export const ORDERS = "/supply/orders" as Route;

/**
 * The strip under the title: what is on its way to the player. With nothing on
 * its way there is no strip: the My orders tab says so.
 */
export function WaitingStrip({
	page,
	signedIn,
	onArrive,
}: {
	page: SupplyPage;
	signedIn: boolean;
	onArrive: () => void;
}) {
	if (!signedIn) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-4 py-3">
				<p className="text-sm">
					Anyone can look around. Sign in to order and to follow your
					deliveries.
				</p>
				<Button
					nativeButton={false}
					render={<a href={steamSignInUrl("/supply")} />}
					size="sm"
				>
					Sign in
				</Button>
			</div>
		);
	}
	const { waiting } = page;
	if (!waiting || waiting.count === 0) {
		return null;
	}
	return (
		<Link
			className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-brand px-4 py-3 text-brand-foreground outline-none transition-colors hover:bg-brand/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
			href={ORDERS}
		>
			<TruckIcon aria-hidden className="size-5 shrink-0" />
			<p className="font-semibold">
				{countLabel(waiting.count, "order")} on the way
				{waiting.nextDeliverAt ? (
					<span className="font-normal">
						, next in{" "}
						<TimeLeft
							doneLabel="a moment"
							onDone={onArrive}
							serverNow={page.now}
							to={waiting.nextDeliverAt}
						/>
					</span>
				) : null}
			</p>
			<span className="ml-auto text-sm underline underline-offset-4">
				See my orders
			</span>
		</Link>
	);
}
