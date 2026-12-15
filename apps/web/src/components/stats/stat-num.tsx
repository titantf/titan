import type { ReactNode } from "react";

import { Num } from "@/components/core/num";

import { fmt } from "./format";

/**
 * A stats figure on screen: "9,999", then "12.3K" with the exact value on
 * hover and for screen readers. An unavailable metric reads as `fmt` does.
 */
export const statNum = (value: number | null | undefined): ReactNode =>
	value === null || value === undefined ? (
		fmt(value)
	) : (
		<Num value={Math.round(value)} />
	);
