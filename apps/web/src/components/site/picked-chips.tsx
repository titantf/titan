import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { XIcon } from "lucide-react";

export interface PickedFilter {
	/** Unique in the list: "map:pl_upward". */
	key: string;
	/** The filter: "Map". */
	label: string;
	onRemove: () => void;
	/** What it is set to: "pl_upward". */
	value: string;
}

/** The filters that are on, each with a cross to drop it. */
export function PickedChips({ picked }: { picked: readonly PickedFilter[] }) {
	if (picked.length === 0) {
		return null;
	}
	return (
		<ul aria-label="Filters on" className="flex flex-wrap gap-1.5">
			{picked.map(({ key, label, onRemove, value }) => (
				<li key={key}>
					<button
						aria-label={`Remove ${label}: ${value}`}
						className="inline-flex h-7 items-center gap-1 rounded-full border border-border px-2.5 text-xs outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
						onClick={(event) => {
							keepFocusNear(event);
							onRemove();
						}}
						type="button"
					>
						<span className="text-muted-foreground">{label}:</span>
						<span className="font-medium">{value}</span>
						<XIcon aria-hidden="true" className="size-3" />
					</button>
				</li>
			))}
		</ul>
	);
}
