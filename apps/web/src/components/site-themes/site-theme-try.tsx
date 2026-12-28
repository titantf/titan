"use client";

import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";

import { useTrial } from "./try-store";

const SiteThemeTryBar = dynamic(
	() =>
		optionalPart(import("./site-theme-try-bar").then((m) => m.SiteThemeTryBar)),
	{ ssr: false }
);

/** The bar's place in the page shell: its code loads with the first try. */
export function SiteThemeTry() {
	return useTrial() ? <SiteThemeTryBar /> : null;
}
