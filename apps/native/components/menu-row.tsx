import type { ComponentProps } from "react";

import { LinkRow } from "@/components/ui";
import { useNewMarks } from "@/hooks/use-new-marks";
import { openScreen } from "@/lib/navigate";
import { type MenuScreen, markOf } from "@/lib/new-marks";

/** A row of a tab that opens the screen `to`, marked while something there is new. */
export function MenuRow({
	to,
	...row
}: Omit<ComponentProps<typeof LinkRow>, "external" | "mark" | "onPress"> & {
	to: MenuScreen;
}) {
	const mark = markOf(to, useNewMarks());
	return <LinkRow {...row} mark={mark} onPress={() => openScreen(to)} />;
}
