"use client";

import { medalIdOfFunction } from "@hype/contracts/medal-items";
import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import type { InspectResult, InventoryRow } from "./types";

/** Medals only (#1546): the medals and their art load with it. */
const MedalInspectButton = dynamic(
	() => import("./medal-inspect-button").then((m) => m.MedalInspectButton),
	{
		loading: () => (
			<Button disabled size="sm">
				Inspect
			</Button>
		),
		ssr: false,
	}
);

/** The Inspect button of a medal, when its owner is known. */
export function medalInspect(
	item: InventoryRow,
	owner: InspectResult["owner"] | undefined,
	onOpen: () => void
): ReactNode {
	const id = medalIdOfFunction(item.function);
	return id && owner ? (
		<MedalInspectButton id={id} onOpen={onOpen} owner={owner} />
	) : null;
}
