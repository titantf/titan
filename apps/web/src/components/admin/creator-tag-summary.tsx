import type { CreatorTag } from "@hype/contracts/creator";

import { formatDate } from "./shared";

const SOURCE_LABEL: Record<NonNullable<CreatorTag["source"]>, string> = {
	admin: "staff edit",
	sponsorship: "approved sponsorship",
};

/** "Set by <name> (approved sponsorship), <date>" or nothing for older tags. */
export function CreatorTagOrigin({ tag }: { tag: CreatorTag }) {
	if (!(tag.setAt && tag.source)) {
		return tag.twitch || tag.youtube ? (
			<p className="text-muted-foreground text-xs">
				Set before titan.tf managed creator tags.
			</p>
		) : null;
	}
	return (
		<p className="text-muted-foreground text-xs">
			{`Last change by ${tag.setBy?.name ?? "Unknown"} (${SOURCE_LABEL[tag.source]}), ${formatDate(tag.setAt)}`}
		</p>
	);
}

/** One handle, or a muted "none". */
export function CreatorHandle({ value }: { value: string }) {
	return value ? (
		<span className="font-mono">@{value}</span>
	) : (
		<span className="text-muted-foreground">none</span>
	);
}
