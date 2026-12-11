"use client";

import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";

import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

import { useOutpostOn } from "./use-outpost-on";

/** The Outpost's frame while its chunk downloads: the title bar and three trades. */
function OpeningOutpost() {
	return (
		<LoadingPart className="space-y-4" label="Opening the Outpost" loading>
			<div className="flex items-center gap-2">
				<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
					The Outpost
				</h2>
			</div>
			{[0, 1, 2].map((row) => (
				<div className="h-36 rounded-xl" key={row} {...SKULLET_BLOCK} />
			))}
		</LoadingPart>
	);
}

/*
 * The Outpost is a chunk of its own, so the Marketplace's other tabs do not
 * download it. It reads its lists in the browser (its address lives in the
 * page link), so the server draws the list's skeleton.
 */
const Outpost = dynamic(() => import("./outpost").then((m) => m.Outpost), {
	loading: OpeningOutpost,
	ssr: false,
});

/** What an old Outpost link shows while the server holds the board off. */
function OutpostClosed({ onLeave }: { onLeave: () => void }) {
	return (
		<div className="flex flex-col items-center gap-3 rounded-xl bg-card p-8 text-center">
			<p className="font-display font-extrabold text-xl uppercase leading-none">
				The Outpost is closed
			</p>
			<p className="max-w-md text-muted-foreground text-sm">
				TF2 trading is switched off on titan.tf right now.
			</p>
			<Button onClick={onLeave} variant="outline">
				Browse listings
			</Button>
		</div>
	);
}

function OpenOutpost({ onLeave }: { onLeave: () => void }) {
	const on = useOutpostOn();
	if (on === false) {
		return <OutpostClosed onLeave={onLeave} />;
	}
	return on ? <Outpost /> : <OpeningOutpost />;
}

/** The Marketplace's TF2 tab; nothing is drawn or loaded while it is shut. */
export function OutpostTab({
	open,
	onLeave,
}: {
	open: boolean;
	onLeave: () => void;
}) {
	return open ? <OpenOutpost onLeave={onLeave} /> : null;
}
