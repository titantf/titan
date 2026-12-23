"use client";

import dynamic from "next/dynamic";

/*
 * The picked medals and level badges of the header's badge row, loaded only
 * on a profile that shows one: the medal collection would otherwise be
 * first-load JS of every profile (bundle budget).
 */
const Blank = () => <span aria-hidden="true" className="ach-shelf-blank" />;

export const ShelfMedal = dynamic(
	() => import("./shelf-badge").then((m) => m.ShelfMedal),
	{ loading: Blank }
);

export const ShelfLevel = dynamic(
	() => import("./shelf-badge").then((m) => m.ShelfLevel),
	{ loading: Blank }
);
