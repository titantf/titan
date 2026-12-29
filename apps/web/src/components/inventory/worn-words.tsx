/**
 * Leave the slot out of sight: on a phone (`true`), or at every width
 * ("always") for a button that never has the room.
 */
export type BriefWorn = boolean | "always";

const placeClass = (brief: BriefWorn) => {
	if (brief === "always") {
		return "sr-only";
	}
	return brief ? "max-md:hidden" : undefined;
};

/** "Equipped · A, Emote 3" on the equip button of an item that is worn. */
export function WornWords({
	brief,
	label,
	where,
}: {
	brief: BriefWorn;
	/** "Equipped", in the reader's language. */
	label: string;
	where: string;
}) {
	return (
		<>
			{label}
			<span className={placeClass(brief)}> · {where}</span>
		</>
	);
}
