import { RotateCcwIcon } from "lucide-react";

import { keepFocusNear } from "../lib/focus-near";
import { Button } from "./button";

/**
 * Puts a list back to its default sort, filters and view. Shown only while
 * something differs from it, so nobody wonders why a list looks empty (#1623).
 */
export function ListReset({
	changed,
	className,
	onReset,
}: {
	changed: boolean;
	className?: string;
	onReset: () => void;
}) {
	return changed ? (
		<Button
			className={className}
			onClick={(event) => {
				keepFocusNear(event);
				onReset();
			}}
			size="sm"
			type="button"
			variant="ghost"
		>
			<RotateCcwIcon data-icon="inline-start" />
			Reset
		</Button>
	) : null;
}
