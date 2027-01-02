import { OptionSelect } from "@hype/ui/components/option-select";

import { DateField } from "@/components/core/date-field";
import { zonePlace } from "@/lib/zone";

import { FieldBox, Section } from "./event-form-fields";
import { REPEAT_OPTIONS } from "./event-form-values";
import type { EventFormValues, RepeatInterval } from "./types";

type Repeat = Pick<EventFormValues, "repeatEnd" | "repeatInterval">;

/** Names the zone of the last day when it is not the editor's own (#5340). */
function repeatEndNote(
	lastDayZone: string,
	zone: string,
	hydrated: boolean
): string {
	const note = "Ignored if no repeat is selected. Max 200 occurrences.";
	return hydrated && lastDayZone !== zone
		? `${note} The last day in ${zonePlace(lastDayZone)}, where the event repeats.`
		: note;
}

/** How often the event comes back, and until when (admins). */
export function EventRepeatSection({
	hydrated,
	lastDayZone,
	onChange,
	step,
	values,
	zone,
}: {
	hydrated: boolean;
	/** The zone whose calendar the last day is on. */
	lastDayZone: string;
	onChange: (patch: Partial<Repeat>) => void;
	step: number;
	values: Repeat;
	zone: string;
}) {
	return (
		<Section step={step} title="Event repeat">
			<FieldBox htmlFor="repeat" label="Repeat">
				<OptionSelect
					id="repeat"
					onValueChange={(next) =>
						onChange({ repeatInterval: next as RepeatInterval })
					}
					options={REPEAT_OPTIONS}
					value={values.repeatInterval}
				/>
			</FieldBox>
			<FieldBox
				htmlFor="repeat-end"
				label="End repeat"
				note={repeatEndNote(lastDayZone, zone, hydrated)}
			>
				<DateField
					disabled={values.repeatInterval === "none"}
					id="repeat-end"
					kind="date"
					onChange={(typed) => onChange({ repeatEnd: typed || null })}
					value={values.repeatEnd ?? ""}
				/>
			</FieldBox>
		</Section>
	);
}
