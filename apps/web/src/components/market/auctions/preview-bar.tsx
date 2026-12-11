"use client";

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

const BASE = "/auctions-preview";

const AUCTION_STATES = [
	"closing",
	"leading",
	"watching",
	"buyout",
	"no-bids",
	"seller",
	"seller-fresh",
	"won",
	"lost",
	"sold",
	"unsold",
];

const PAGES: [string, string][] = [
	["Marketplace", ""],
	["My bids", "?scope=bids"],
	["My auctions", "?scope=mine"],
	["Shelves full", "?shelves=full"],
	["Over the limit", "?shelves=over"],
	["At the cap", "?shelves=cap"],
	["Signed out", "?viewer=guest"],
	["Low on credits", "?view=auction&id=closing&viewer=poor"],
];

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span className="text-foreground font-medium">{label}</span>
			{children}
		</div>
	);
}

/**
 * Preview only: jump between the sample states and poke the sample auction
 * (a rival bid, the last seconds). `data-preview-bar` lets the screenshot
 * script hide it.
 */
export function PreviewBar({
	onRival,
	onJump,
}: {
	/** Set on a running auction page. */
	onRival?: () => void;
	onJump?: (msLeft: number) => void;
}) {
	return (
		<aside
			aria-label="Preview controls"
			className="mx-auto mb-8 w-full max-w-6xl px-4 md:px-6"
			data-preview-bar
		>
			<div className="bg-tint text-muted-foreground space-y-2 rounded-xl p-3 text-xs">
				<p>Sample data, preview only. Nothing here touches the live market.</p>
				{onRival && onJump ? (
					<Row label="This auction">
						<Button onClick={onRival} size="xs" variant="outline">
							A rival bids
						</Button>
						<Button onClick={() => onJump(310_000)} size="xs" variant="outline">
							Jump to 5:10 left
						</Button>
						<Button onClick={() => onJump(20_000)} size="xs" variant="outline">
							Jump to 0:20 left
						</Button>
					</Row>
				) : null}
				<Row label="Pages">
					{PAGES.map(([label, query]) => (
						<Link
							className="underline"
							href={`${BASE}${query}` as Route}
							key={label}
						>
							{label}
						</Link>
					))}
				</Row>
				<Row label="Auction states">
					{AUCTION_STATES.map((id) => (
						<Link
							className="underline"
							href={`${BASE}?view=auction&id=${id}` as Route}
							key={id}
						>
							{id}
						</Link>
					))}
				</Row>
			</div>
		</aside>
	);
}
