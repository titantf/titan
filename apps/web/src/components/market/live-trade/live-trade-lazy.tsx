"use client";

import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";

/** Not what a page is opened for: its code comes after the first load. */
export const LiveTradeFloat = dynamic(
	() =>
		optionalPart(import("./live-trade-float").then((m) => m.LiveTradeFloat)),
	{ ssr: false }
);
