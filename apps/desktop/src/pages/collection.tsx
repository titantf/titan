// A collection's own page (#downloads/collection-<key>, #1542): what it is,
// one button for everything that is missing, and its parts, each with its own
// install, update and uninstall.
import { PackIcon } from "@hype/ui/components/pack-icon";
import { DownloadIcon, RefreshCwIcon, Trash2Icon, XIcon } from "lucide-react";

import {
	type CollectionControls,
	useCollectionControls,
} from "../components/collection-controls";
import { coverPack } from "../components/collection-row";
import { DownloadFrame, DownloadPanel } from "../components/download-frame";
import { DlButton, StateChip } from "../components/download-item";
import { PackRow } from "../components/pack-row";
import {
	type CollectionView,
	installedParts,
	type Now,
	partsSize,
	partsToGet,
} from "../lib/collections";
import { packTeam, sizeText } from "../lib/pack-look";
import { cardArt } from "../lib/pictures-art";

function CollectionActions({
	controls: { busy, canGet, canUninstall, label, missing, on, state },
}: {
	controls: CollectionControls;
}) {
	if (busy) {
		return (
			<>
				<StateChip state={state} />
				<DlButton big icon={<XIcon />} label="Cancel" onClick={on.cancel} />
			</>
		);
	}
	return (
		<>
			{canUninstall ? (
				<DlButton
					icon={<Trash2Icon />}
					iconOnly
					label="Uninstall"
					look="ghost"
					onClick={on.uninstall}
				/>
			) : null}
			{missing.length > 0 && label === "Update" ? null : (
				<StateChip state={state} />
			)}
			{missing.length > 0 ? (
				<DlButton
					big
					disabled={!canGet}
					icon={label === "Update" ? <RefreshCwIcon /> : <DownloadIcon />}
					label={label}
					look="brand"
					onClick={on.get}
				/>
			) : null}
		</>
	);
}

function Facts({ collection }: { collection: CollectionView }) {
	const toGet = partsToGet(collection);
	const facts = [
		["Total size", sizeText(partsSize(collection.parts))],
		[
			"Parts installed",
			`${installedParts(collection)} of ${collection.parts.length}`,
		],
		...(toGet.length > 0 && installedParts(collection) > 0
			? [["Size of the parts to get", sizeText(partsSize(toGet))]]
			: []),
	];
	return (
		<dl className="dl-facts">
			{facts.map(([label, value]) => (
				<div key={label}>
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}

export function CollectionPage({
	collection,
	now,
	onBack,
	onOpen,
	tf2Found,
	views,
}: {
	collection: CollectionView;
	now: Now;
	onBack: () => void;
	onOpen: (key: string) => void;
	tf2Found: boolean;
	views: readonly CollectionView[];
}) {
	const { description, name, parts } = collection;
	const controls = useCollectionControls(collection, views, now, tf2Found);
	const cover = coverPack(collection);
	const art = cover ? cardArt(cover.key) : null;
	return (
		<>
			<DownloadFrame
				actions={<CollectionActions controls={controls} />}
				art={art && { ...art, shots: [] }}
				description={description}
				icon={cover ? <PackIcon name={name} pack={cover.key} /> : null}
				live={
					<section aria-label="What's inside" className="dl-inside">
						<h2>What's inside</h2>
						<div className="dl-rows">
							{parts.map(({ kind, pack }) => (
								<PackRow
									inside={kind === "assets" ? "Models and sounds" : undefined}
									key={pack.key}
									onOpen={onOpen}
									pack={pack}
									progress={now.progress[pack.key]}
									tf2Found={tf2Found}
									view="list"
								/>
							))}
						</div>
					</section>
				}
				name={name}
				onBack={onBack}
				team={packTeam(cover?.key ?? collection.key)}
			>
				<DownloadPanel title="About this collection">
					<Facts collection={collection} />
				</DownloadPanel>
				<DownloadPanel title="Good to know">
					<p>
						Install gets only the parts you don't have. A file that two parts
						share is downloaded and stored once.
					</p>
				</DownloadPanel>
			</DownloadFrame>
			{controls.dialog}
		</>
	);
}
