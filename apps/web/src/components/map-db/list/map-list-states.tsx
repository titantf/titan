import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { CloudOffIcon, MapIcon, SearchXIcon } from "lucide-react";

import { MODE_LABEL } from "../mode-meta";
import type { MapListState } from "./url-state";

const PANEL = "rounded-xl bg-card py-12";

/** The API failed: say so, keep it calm, offer a retry. */
export function MapListError({
	message,
	onRetry,
	retrying,
}: {
	message: string;
	onRetry: () => void;
	retrying: boolean;
}) {
	return (
		<Empty className={PANEL} role="alert">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<CloudOffIcon />
				</EmptyMedia>
				<EmptyTitle>Couldn't load the maps</EmptyTitle>
				<EmptyDescription>{message}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button disabled={retrying} onClick={onRetry} variant="secondary">
					{retrying ? "Trying again" : "Try again"}
				</Button>
			</EmptyContent>
		</Empty>
	);
}

/** No map in the database at all (a fresh install or an empty table). */
export function EmptyDatabase() {
	return (
		<Empty className={PANEL}>
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<MapIcon />
				</EmptyMedia>
				<EmptyTitle>No maps yet</EmptyTitle>
				<EmptyDescription>
					Maps show up here when staff add them to our servers.
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<a className={buttonVariants({ variant: "secondary" })} href="#request">
					Request a map
				</a>
			</EmptyContent>
		</Empty>
	);
}

/** "Nothing matches" for a search or mode, with one way out. */
export function NoResults({
	state,
	onClear,
}: {
	state: MapListState;
	onClear: () => void;
}) {
	const mode = state.mode ? MODE_LABEL[state.mode] : null;
	let text = `There are no ${mode ?? ""} maps on our servers yet.`;
	if (state.q) {
		text = `Nothing found for “${state.q}”${mode ? ` in ${mode}` : ""}. Check the spelling or try the BSP name, like cp_badlands.`;
	}
	return (
		<Empty className={PANEL}>
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<SearchXIcon />
				</EmptyMedia>
				<EmptyTitle>No maps match</EmptyTitle>
				<EmptyDescription>{text}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					onClick={(event) => {
						keepFocusNear(event);
						onClear();
					}}
					variant="secondary"
				>
					Clear filters
				</Button>
			</EmptyContent>
		</Empty>
	);
}
