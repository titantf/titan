import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";

/** "3 new messages", "99+ new messages" for the jump button. */
export function newMessagesLabel(count: number): string {
	if (count > 99) {
		return "99+ new messages";
	}
	return `${count} new ${count === 1 ? "message" : "messages"}`;
}

/**
 * The way down in every chat, over the end of its list: blue with the count
 * while unread messages wait below. Its parent is `relative`.
 */
export function JumpToLatest({
	count,
	onClick,
}: {
	count: number;
	onClick: () => void;
}) {
	return (
		<Button
			className={cn(
				"absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md",
				count > 0 ? "bg-brand text-brand-foreground hover:bg-brand/85" : null
			)}
			onClick={onClick}
			size="sm"
			variant="secondary"
		>
			<ChevronDownIcon />
			{count > 0 ? newMessagesLabel(count) : "Jump to latest"}
		</Button>
	);
}
