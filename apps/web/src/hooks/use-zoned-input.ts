"use client";

import { useCallback, useState } from "react";

import { useShownZone } from "@/hooks/use-viewer-zone";
import type { DateInput } from "@/lib/utc";
import { inZone, storedDraft, typedDraft } from "@/lib/zoned-input";

/**
 * The state of one `<input type="datetime-local">` typed on the viewer's
 * clock (#1476): `value` and `onChange` for the input, `iso` to save (null
 * while empty), `zone` for the label (`zonePlace`), and `setInstant` to fill
 * the field from a moment. Starts at `stored`. The server and the hydrating
 * browser show it in UTC, so the markup matches.
 */
export function useZonedInput(stored?: DateInput) {
	const zone = useShownZone();
	const [draft, setDraft] = useState(() => storedDraft(stored));
	const setInstant = useCallback(
		(at: DateInput) => setDraft(storedDraft(at)),
		[]
	);
	const shown = inZone(draft, zone);
	return {
		iso: shown.instant,
		onChange: (text: string) => setDraft(typedDraft(text, zone, stored)),
		setInstant,
		value: shown.text,
		zone,
	};
}
