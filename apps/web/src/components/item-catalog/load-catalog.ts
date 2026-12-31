// Server-side reads of the item catalog (#1078). Imports next/headers through
// lib/api: server components only. Both endpoints are public and the same
// for every viewer, so Next's data cache shares them (the API caches its
// snapshot of every definition for a minute too).
import type {
	CatalogDetail,
	CatalogPage,
} from "@hype/contracts/item-catalog-schemas";
import { cache } from "react";

import { ApiError, apiGetPublic } from "@/lib/api";

import { type CatalogListState, catalogApiQuery } from "./url-state";

/** Seconds Next may reuse a catalog read (the API's snapshot lives 60). */
export const CATALOG_REVALIDATE = 60;

export type CatalogPageData =
	{ ok: true; page: CatalogPage } | { ok: false; message: string };

/** One page of the catalog for the URL state; never throws. */
export async function loadCatalogPage(
	state: CatalogListState
): Promise<CatalogPageData> {
	try {
		const page = await apiGetPublic<CatalogPage>(
			"/api/items/catalog",
			catalogApiQuery(state),
			{ revalidate: CATALOG_REVALIDATE }
		);
		return { ok: true, page };
	} catch (error) {
		return {
			message:
				error instanceof ApiError
					? error.message
					: "The item catalog did not answer. Try again in a moment.",
			ok: false,
		};
	}
}

/**
 * One item's catalog page by the ref its slug starts with, request-cached so
 * metadata and page share one read. Null when no item has the ref; other
 * failures go to the error boundary.
 */
export const loadCatalogDetail = cache(
	async (ref: string): Promise<CatalogDetail | null> => {
		try {
			return await apiGetPublic<CatalogDetail>(
				`/api/items/catalog/${encodeURIComponent(ref)}`,
				{},
				{ revalidate: CATALOG_REVALIDATE }
			);
		} catch (error) {
			if (
				error instanceof ApiError &&
				(error.status === 400 || error.status === 404)
			) {
				return null;
			}
			throw error;
		}
	}
);
