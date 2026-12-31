import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";

/** The empty box of a ledger: nothing yet, or nothing for these filters. */
export function NoRows({
	filtered,
	empty,
}: {
	filtered: boolean;
	empty: string;
}) {
	const hint = filtered ? "Widen the dates or clear the filters." : empty;
	return (
		<Empty className="bg-card">
			<EmptyHeader>
				<EmptyTitle>
					{filtered ? "No entries match these filters" : "No entries yet"}
				</EmptyTitle>
				<EmptyDescription>{hint}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}
