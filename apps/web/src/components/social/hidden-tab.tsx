import {
	Empty,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { LockIcon } from "lucide-react";

/** A profile tab its player keeps private (#3638): it says so in one line. */
export function HiddenTab({ message }: { message: string }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<LockIcon />
				</EmptyMedia>
				<EmptyTitle>{message}</EmptyTitle>
			</EmptyHeader>
		</Empty>
	);
}
