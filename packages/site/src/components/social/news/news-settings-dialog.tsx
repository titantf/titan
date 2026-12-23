"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";

import { useListsAfterClose } from "./news-data";
import { NewsSettings } from "./news-settings";

/** Goes when the dialog closes: that is when the feed reloads. */
function OpenSettings() {
	return <NewsSettings onLists={useListsAfterClose()} />;
}

/** The news settings where the news is: on a news post and the empty filter. */
export function NewsSettingsDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>News settings</DialogTitle>
					<DialogDescription>
						News bots post headlines from outside sites to the feed. They are
						marked News bot.
					</DialogDescription>
				</DialogHeader>
				<OpenSettings />
			</DialogContent>
		</Dialog>
	);
}
