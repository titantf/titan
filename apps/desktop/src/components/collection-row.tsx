// One collection on the Downloads page (#1542): the same picture card, list
// row or compact tile as a pack, with one button for all its parts. The parts
// are on its own page (pages/collection.tsx).
import { PackIcon } from "@hype/ui/components/pack-icon";
import {
	CheckIcon,
	DownloadIcon,
	EllipsisIcon,
	RefreshCwIcon,
	XIcon,
} from "lucide-react";

import {
	type CollectionView,
	collectionFigures,
	collectionInside,
	collectionItem,
	type Now,
} from "../lib/collections";
import { packTeam } from "../lib/pack-look";
import { cardArt } from "../lib/pictures-art";
import type { ViewMode } from "../lib/view-mode";
import {
	type CollectionControls,
	useCollectionControls,
} from "./collection-controls";
import { menuKeys, useContextMenu } from "./context-menu";
import { DlButton, DownloadItem } from "./download-item";
import { openMenuFrom } from "./pack-controls";

/** The part whose picture, icon and colour stand for the collection. */
export function coverPack(view: CollectionView) {
	const pictured = view.parts.find((part) => cardArt(part.pack.key));
	const assets = view.parts.find((part) => part.kind === "assets");
	return (pictured ?? assets ?? view.parts[0])?.pack;
}

function CollectionAction({
	compact,
	controls: { busy, canGet, label, missing, on, state },
	name,
}: {
	compact: boolean;
	controls: CollectionControls;
	name: string;
}) {
	if (busy) {
		return (
			<>
				{compact ? <span>{state.label}</span> : null}
				<DlButton
					icon={<XIcon />}
					iconOnly={compact}
					label="Cancel"
					name={`${name}: cancel`}
					onClick={on.cancel}
				/>
			</>
		);
	}
	if (missing.length > 0) {
		const update = label === "Update";
		return (
			<DlButton
				disabled={!canGet}
				icon={update ? <RefreshCwIcon /> : <DownloadIcon />}
				iconOnly={compact}
				label={label}
				look={update ? "brand" : "soft"}
				name={`${name}: ${label.toLowerCase()}`}
				onClick={on.get}
			/>
		);
	}
	if (compact && state.kind === "installed") {
		return (
			<span className="dl-tick">
				<CheckIcon aria-label="Installed" role="img" />
			</span>
		);
	}
	return (
		<DlButton
			icon={<EllipsisIcon />}
			iconOnly
			label="More"
			look="ghost"
			name={`${name}: more`}
			onClick={openMenuFrom}
		/>
	);
}

export function CollectionRow({
	collection,
	now,
	onOpen,
	tf2Found,
	view,
	views,
}: {
	collection: CollectionView;
	now: Now;
	onOpen: (item: string) => void;
	tf2Found: boolean;
	view: ViewMode;
	/** Every collection, for the parts that another one uses too. */
	views: readonly CollectionView[];
}) {
	const { key, name } = collection;
	const controls = useCollectionControls(collection, views, now, tf2Found);
	const menuFor = useContextMenu();
	const compact = view === "compact";
	const { failure, state } = controls;
	const cover = coverPack(collection);
	// A tile has no chip, so its one line says how much is there.
	const partly = compact && state.kind === "none" && state.label;
	return (
		<>
			<DownloadItem
				action={
					<CollectionAction compact={compact} controls={controls} name={name} />
				}
				art={cover ? cardArt(cover.key) : null}
				className="ln-collection"
				description={collection.description}
				hint={compact ? null : collectionInside(collection)}
				icon={cover ? <PackIcon name={name} pack={cover.key} /> : null}
				meta={
					partly ? `Collection · ${state.label}` : collectionFigures(collection)
				}
				name={name}
				note={failure ? now.progress[failure.pack.key]?.message : null}
				onContextMenu={menuFor(controls.menu, name)}
				onKeyDown={menuKeys(controls.menu)}
				onOpen={() => onOpen(collectionItem(key))}
				state={state}
				team={packTeam(cover?.key ?? key)}
				view={view}
			/>
			{controls.dialog}
		</>
	);
}
