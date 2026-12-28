"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";
import "@/achievements.css";

/*
 * The picked medals and level badges of the header's badge row, loaded only
 * on a profile that shows one: the medal collection would otherwise be
 * first-load JS of every profile (bundle budget).
 */
const Blank = () => <span aria-hidden="true" className="ach-shelf-blank" />;

export const ShelfMedal = dynamic(
	() =>
		optionalPart(
			import("./shelf-badge").then((m) => m.ShelfMedal),
			Blank
		),
	{ loading: Blank }
);

export const ShelfLevel = dynamic(
	() =>
		optionalPart(
			import("./shelf-badge").then((m) => m.ShelfLevel),
			Blank
		),
	{ loading: Blank }
);
