"use client";

import { STAFF_ITEM_FIELD_BY_KEY } from "@hype/contracts/staff-item-registry";
import { useEffect, useState } from "react";

import { DateField } from "@/components/core/date-field";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { zonePlace } from "@/lib/zone";
import {
	inZone,
	storedDraft,
	typedDraft,
	type ZonedDraft,
} from "@/lib/zoned-input";

import { EditorField, fieldId } from "./editor-inputs";

/** The stored value of a draft: epoch ms, 0 while there is no date. */
const msOf = ({ instant }: ZonedDraft): number =>
	instant ? Math.max(0, Date.parse(instant)) : 0;

/** "On sale from" or "On sale until", typed on the viewer's clock. */
export function SaleDateField({
	field,
	locked,
	onChange,
	value,
}: {
	field: "saleEndsAt" | "saleStartsAt";
	locked: boolean;
	onChange: (ms: number) => void;
	/** Epoch ms, 0 for no date. */
	value: number;
}) {
	const zone = useShownZone();
	const [draft, setDraft] = useState(() => storedDraft(value));
	// The value changed from outside (reset, a revert): show it.
	useEffect(() => {
		setDraft((old) => (msOf(old) === value ? old : storedDraft(value)));
	}, [value]);
	return (
		<EditorField
			field={field}
			help={`On your clock (${zonePlace(zone)}). ${STAFF_ITEM_FIELD_BY_KEY[field].help}`}
			locked={locked}
		>
			<DateField
				className="max-w-60"
				disabled={locked}
				id={fieldId(field)}
				kind="datetime"
				onChange={(typed) => {
					const next = typedDraft(typed, zone);
					setDraft(next);
					onChange(msOf(next));
				}}
				value={inZone(draft, zone).text}
			/>
		</EditorField>
	);
}
