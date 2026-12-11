"use client";

// The TF2 item catalog of one class, fetched once a page by the stage.

import type { ClassCatalog, TfClass } from "@hype/tf-stage";
import { DEFAULT_ASSET_BASE, fetchCatalog } from "@hype/tf-stage";
import { useEffect, useState } from "react";

export type CatalogState =
	| { catalog: ClassCatalog; state: "ready" }
	| { catalog: null; state: "loading" | "failed" };

const LOADING: CatalogState = { catalog: null, state: "loading" };

/** `active` false (a skeleton's sample card) fetches nothing and stays loading. */
export function useCatalog(cls: TfClass, active = true): CatalogState {
	const [loaded, setLoaded] = useState<{
		answer: CatalogState;
		cls: TfClass;
	} | null>(null);

	useEffect(() => {
		if (!active) {
			return;
		}
		let live = true;
		fetchCatalog(DEFAULT_ASSET_BASE, cls)
			.then((catalog): CatalogState => ({ catalog, state: "ready" }))
			.catch((): CatalogState => ({ catalog: null, state: "failed" }))
			.then((answer) => {
				if (live) {
					setLoaded({ answer, cls });
				}
			});
		return () => {
			live = false;
		};
	}, [active, cls]);

	// The catalog of the class before this one never stands in for this one.
	return loaded?.cls === cls ? loaded.answer : LOADING;
}
