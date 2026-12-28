"use client";

// The stats of a weapon given by its attributes (#1818). It needs the words
// of every attribute: ./attribute-changes-lazy has it for client pages.
import type { BalanceAttribute } from "@hype/contracts/balance/lists";
import { statLines } from "@hype/contracts/balance/stat-words";

import { StatLines, type StatLinesProps } from "@/components/tf2/stat-lines";

export function WeaponStats({
	attributes,
	...props
}: Omit<StatLinesProps, "stats"> & {
	attributes: readonly BalanceAttribute[];
}) {
	return <StatLines {...props} stats={statLines(attributes)} />;
}
