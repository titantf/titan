import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import type { ProfileFirst } from "@/components/social/profile-first";
import {
	type CollectionView,
	collectionHref,
	collectionTitle,
} from "@/config/collection-views";
import { ApiError, apiGet, isMalformedRef } from "@/lib/api";
import { ownerIsOpen, ownerName } from "@/lib/og/inventory-model";
import { describe, pageMetadata } from "@/lib/seo";
import { count, plural } from "@/lib/seo-schema-social";

import { collectionTop } from "./collection-top";
import type { CollectionResponse } from "./types";

/**
 * The collection for metadata, the top of the tab and the 404 (one request per
 * render; the items of the book, and how many of each the player had, are read
 * in the browser). `missing`: no such player; `private`: a private profile or
 * inventory; `unavailable`: any other failure.
 */
type CollectionRead =
	| { data: CollectionResponse }
	| { status: "missing" | "unavailable" }
	| { message: string; status: "private" };

const read = cache(
	async (user: string, view: CollectionView): Promise<CollectionRead> => {
		try {
			const data = await apiGet<CollectionResponse>(
				`/api/inventory/collection/${encodeURIComponent(user)}`,
				{ counts: "0", view }
			);
			return { data };
		} catch (error) {
			if (error instanceof ApiError) {
				if (error.status === 404 || isMalformedRef(error)) {
					return { status: "missing" };
				}
				if (error.status === 401 || error.status === 403) {
					return { message: error.message, status: "private" };
				}
			}
			return { status: "unavailable" };
		}
	}
);

/** "Heavy's collection book on titan.tf: 214 of 1,050 items (20%) across 12 sets." */
function collectionDescription(data: CollectionResponse): string {
	const sets = data.sections.filter((section) => section.total > 0).length;
	const what =
		data.view === "book" ? "collection book" : "collection checklist";
	const percent = Math.floor(data.percent);
	return describe(
		`${ownerName(data.owner)}'s ${what} on titan.tf: ${count(data.count)} of ${plural(data.total, "item")} (${percent}%) across ${plural(sets, "set")}.`
	);
}

/** What a page says without naming what is in it. */
const plainLine = (view: CollectionView) =>
	`A player's collection ${view} of titan.tf items.`;

/** Title, description and address of one view of a player's collection. */
export async function playerCollectionMetadata(
	user: string,
	view: CollectionView
): Promise<Metadata> {
	const result = await read(user, view);
	if ("data" in result) {
		const { data } = result;
		// A private or banned player's items stay out of search and previews.
		const open = await ownerIsOpen(data.owner);
		return pageMetadata({
			description: open ? collectionDescription(data) : plainLine(view),
			image: null,
			// An empty book has nothing to find, and the checklist only repeats
			// the backpack.
			noindex: !open || data.count === 0 || view === "checklist",
			path: collectionHref(view, data.owner.steamId),
			title: `${ownerName(data.owner)} · ${collectionTitle(view)}`,
		});
	}
	if (result.status === "missing") {
		notFound();
	}
	return pageMetadata({
		description: result.status === "private" ? result.message : plainLine(view),
		image: null,
		noindex: true,
		path: collectionHref(view, user),
		title: collectionTitle(view),
	});
}

/**
 * What the Collection tab shows before its scripts run (#3152): the top of the
 * view it opens on. Nothing when the book can't be read; the tab says why.
 */
export async function readCollectionTop(
	user: string,
	view: CollectionView
): Promise<ProfileFirst> {
	const result = await read(user, view);
	return "data" in result
		? { collection: { top: collectionTop(result.data), view } }
		: {};
}
