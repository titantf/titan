import { plainText } from "@hype/contracts/colour-codes";
import {
	formatSerial,
	type ItemHistory,
	parseSerial,
} from "@hype/contracts/item-history";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { brandCardStill } from "@/components/items/brand-cards/spec";
import { ItemHistoryView } from "@/components/items/history/item-history-view";
import { itemHref } from "@/components/items/history/item-href";
import { apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ serial: string }>;
}

/** The segment as typed (`12045`, `12,045`, `%2312%2C045`) and the serial it names. */
async function serialOf(params: Props["params"]) {
	const { serial: segment } = await params;
	let typed = segment;
	try {
		typed = decodeURIComponent(segment);
	} catch {
		// A broken escape cannot be a serial: parseSerial answers null.
	}
	return { serial: parseSerial(typed), typed };
}

/**
 * One fetch for metadata and page, WITH the viewer's session: the answer
 * differs per viewer (a private player sees their own name, staff see every
 * name and the reference ids), so it never goes through the shared cache.
 * Null when no copy has this serial.
 */
const load = cache((serial: number) =>
	apiGetOrNull<ItemHistory>(`/api/items/history/${serial}`)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { serial } = await serialOf(params);
	const history = serial === null ? null : await load(serial);
	if (!history) {
		return { title: "Item not found" };
	}
	const name = `${history.item.quality} ${plainText(history.item.name)}`;
	// titan.tf's own cards share as their drawn card.
	const card = brandCardStill(history.item.image, history.item.name);
	return {
		description: `Ownership history of ${name} ${formatSerial(history.serial)}: where it came from and every owner since.`,
		openGraph: card ? { images: [card] } : undefined,
		title: `${name} ${formatSerial(history.serial)}`,
	};
}

/** The ownership history of one item copy, by its serial. */
export default async function ItemHistoryPage({ params }: Props) {
	const { serial, typed } = await serialOf(params);
	if (serial === null) {
		notFound();
	}
	if (typed !== String(serial)) {
		// `/item/12,045` and `/item/%2312045` have one address: `/item/12045`.
		const canonical = itemHref(serial);
		redirect(canonical);
	}
	const history = await load(serial);
	if (!history) {
		notFound();
	}
	return <ItemHistoryView initial={history} />;
}
