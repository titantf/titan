"use client";

// The profile's trophy shelf (#52): every bounty head the player took, newest
// first (GET /api/bounty-heads/players/:steamId). Each opens its item page.

import type { TrophyHead, TrophyShelf } from "@hype/contracts/bounty-head";
import { BOUNTY_HEAD_ITEM_TYPE } from "@hype/contracts/bounty-head-item";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useState } from "react";

import { Num } from "@/components/core/num";
import { HistoryTileLink } from "@/components/items/history/history-link";
import { ItemImg, itemFrame } from "@/components/items/item-image";

import { headLabel } from "./head-text";

/** Heads before "Show all": two rows. */
const FIRST = 8;
const QUALITY = "Epic";

function ShelfHead({ trophy }: { trophy: TrophyHead }) {
	const { head, serial } = trophy;
	return (
		<HistoryTileLink name={headLabel(head)} serial={serial}>
			<span
				className="item-frame flex aspect-square items-center justify-center p-1"
				{...itemFrame(QUALITY)}
			>
				<ItemImg
					alt={headLabel(head)}
					effect={{ fn: null, head, type: BOUNTY_HEAD_ITEM_TYPE }}
					image={null}
					preview={{
						head,
						name: BOUNTY_HEAD_ITEM_TYPE,
						quality: QUALITY,
						serial,
						type: BOUNTY_HEAD_ITEM_TYPE,
					}}
				/>
			</span>
		</HistoryTileLink>
	);
}

export function TrophyShelfCard({ shelf }: { shelf: TrophyShelf }) {
	const [all, setAll] = useState(false);
	const shown = all ? shelf.heads : shelf.heads.slice(0, FIRST);
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle className="flex items-baseline justify-between gap-2">
					Trophy shelf
					<span className="font-normal text-muted-foreground text-xs">
						<Num value={shelf.total} />{" "}
						{shelf.total === 1 ? "bounty head" : "bounty heads"}
					</span>
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<ul className="grid grid-cols-4 gap-2">
					{shown.map((trophy) => (
						<li key={trophy.id}>
							<ShelfHead trophy={trophy} />
						</li>
					))}
				</ul>
				{shelf.heads.length > FIRST ? (
					<Button
						aria-expanded={all}
						className="w-full"
						onClick={() => setAll((on) => !on)}
						size="sm"
						variant="outline"
					>
						{all ? "Show fewer" : `Show ${shelf.heads.length}`}
					</Button>
				) : null}
			</CardContent>
		</Card>
	);
}
