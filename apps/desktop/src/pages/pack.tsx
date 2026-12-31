// One download's own page (#downloads/<key>): its picture, what it is, its
// screenshots, and everything that can be done with it.

import { PackIcon } from "@hype/ui/components/pack-icon";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	DownloadIcon,
	ExternalLinkIcon,
	FolderOpenIcon,
	PowerIcon,
	RefreshCwIcon,
	ShieldCheckIcon,
	Trash2Icon,
	WrenchIcon,
	XIcon,
} from "lucide-react";
import {
	BackLink,
	DownloadFrame,
	DownloadPanel,
} from "../components/download-frame";
import { DlButton, Logo, StateChip } from "../components/download-item";
import {
	type PackControls,
	usePackControls,
} from "../components/pack-controls";
import { PackFiles } from "../components/pack-files";
import { PageBody } from "../components/page";
import { ScreenshotsPanel } from "../components/screenshots-panel";
import { type CollectionView, collectionFigures } from "../lib/collections";
import { formatNumber } from "../lib/format";
import { MODS, type ModInfo } from "../lib/mods";
import { speedText } from "../lib/network-speed";
import {
	packCount,
	packFigures,
	packSize,
	packTeam,
	relatedPacks,
	sizeText,
} from "../lib/pack-look";
import { isPicturesPack, savedToNote } from "../lib/pack-target";
import { cardArt, WE_ARE_TITAN } from "../lib/pictures-art";
import { useCommand } from "../lib/queries";
import { formatDate, timeAgo, useTimeZone } from "../lib/time";
import type { PackView, ProgressEvent } from "../lib/types";

function PackActions({
	controls: { canFetch, on, state },
	pack,
}: {
	controls: PackControls;
	pack: PackView;
}) {
	if (state.kind === "running" || state.kind === "waiting") {
		return <DlButton big icon={<XIcon />} label="Cancel" onClick={on.cancel} />;
	}
	const update = pack.status === "outdated";
	return (
		<>
			{pack.local ? (
				<>
					<DlButton
						disabled={!canFetch}
						icon={<ShieldCheckIcon />}
						iconOnly
						label="Verify files"
						look="ghost"
						onClick={on.verify}
					/>
					<DlButton
						disabled={!canFetch}
						icon={<WrenchIcon />}
						iconOnly
						label="Repair"
						look="ghost"
						onClick={on.repair}
					/>
					<DlButton
						icon={<FolderOpenIcon />}
						iconOnly
						label="Open folder"
						look="ghost"
						onClick={on.openFolder}
					/>
					<DlButton
						icon={<Trash2Icon />}
						iconOnly
						label="Uninstall"
						look="ghost"
						onClick={on.uninstall}
					/>
				</>
			) : null}
			{update || pack.status === "not_installed" ? (
				<DlButton
					big
					disabled={!canFetch}
					icon={update ? <RefreshCwIcon /> : <DownloadIcon />}
					label={update ? "Update" : "Install"}
					look="brand"
					onClick={on.install}
				/>
			) : (
				<StateChip state={state} />
			)}
			{pack.status === "disabled" ? (
				<DlButton
					big
					icon={<PowerIcon />}
					label="Turn on"
					look="brand"
					onClick={on.turnOn}
				/>
			) : null}
		</>
	);
}

/** The strip under the picture while the pack runs, or why it failed or waits. */
export function Live({
	pack,
	progress,
	state,
	waits,
}: {
	pack: Pick<PackView, "name">;
	progress?: ProgressEvent;
	state: PackControls["state"];
	waits?: PackControls["waits"];
}) {
	if (waits) {
		return <div className="dl-activity">{waits}</div>;
	}
	if (state.kind === "failed") {
		return progress?.message ? (
			<div className="dl-activity" data-failed="" role="alert">
				{progress.message}
			</div>
		) : null;
	}
	if (state.kind !== "running" && state.kind !== "waiting") {
		return null;
	}
	const figures =
		progress && progress.bytesTotal > 0
			? `${sizeText(progress.bytesDone)} of ${sizeText(progress.bytesTotal)}`
			: null;
	const files =
		!figures && progress && progress.filesTotal > 0
			? `${formatNumber(progress.filesDone)} of ${formatNumber(progress.filesTotal)} files`
			: null;
	const speed =
		progress?.phase === "downloading" && progress.bytesPerSec > 0
			? speedText(progress.bytesPerSec)
			: null;
	return (
		<div className="dl-activity">
			<div className="dl-grow">
				<div className="dl-line">
					<b>
						{state.label}
						{state.kind === "running" && state.percent !== null
							? ` ${state.percent}%`
							: ""}
					</b>
					<span>{[figures ?? files, speed].filter(Boolean).join(" · ")}</span>
				</div>
				<Progress
					aria-label={`${pack.name}: ${state.label}`}
					className="dl-bar"
					value={state.percent}
				/>
			</div>
		</div>
	);
}

function PackFacts({ pack }: { pack: PackView }) {
	const [count, ...noun] = packCount(pack).split(" ");
	const mod = Boolean(MODS[pack.key]);
	// The day it changed on the player's calendar (#960), not this PC's.
	const zone = useTimeZone();
	const published = formatDate(pack.remote?.publishedAt ?? "", zone);
	return (
		<DownloadPanel title={mod ? "About this download" : "About this pack"}>
			<dl className="dl-facts">
				<div>
					<dt>{pack.remote ? "Download size" : "Size"}</dt>
					<dd>{sizeText(packSize(pack))}</dd>
				</div>
				{count === "0" ? null : (
					<div>
						<dt className="capitalize">{noun.join(" ")}</dt>
						<dd>{count}</dd>
					</div>
				)}
				{published ? (
					<div data-words="">
						<dt>Last changed</dt>
						<dd>{published}</dd>
					</div>
				) : null}
				{pack.local ? (
					<div data-words="">
						<dt>Installed</dt>
						<dd>{timeAgo(pack.local.installedAt)}</dd>
					</div>
				) : null}
			</dl>
		</DownloadPanel>
	);
}

/** Who made a HUD or mod, with its own page, and what to know about it. */
function ModPanels({ mod }: { mod: ModInfo }) {
	const open = useCommand("open_link");
	return (
		<>
			<DownloadPanel title="Good to know">
				<p>{mod.note}</p>
			</DownloadPanel>
			<DownloadPanel title="Made by">
				<p>{mod.by}.</p>
				<div className="mt-3 flex flex-wrap gap-2 empty:hidden">
					{mod.links.map(([label, url]) => (
						<DlButton
							icon={<ExternalLinkIcon />}
							key={url}
							label={label}
							onClick={() => open.mutate({ url })}
						/>
					))}
				</div>
			</DownloadPanel>
		</>
	);
}

/** Whose pictures a Titan pack's page shows. */
function PictureCredits({ pack }: { pack: PackView }) {
	return (
		<DownloadPanel title="Picture credits">
			<p>
				{pack.key === WE_ARE_TITAN
					? "Titan players, from the We Are Titan site."
					: "Team Fortress 2 wiki, Machine Attacks, the maps' makers and Titan's own map pictures."}
			</p>
		</DownloadPanel>
	);
}

function PackPage({
	collection,
	onBack,
	onOpen,
	pack,
	packs,
	progress,
	tf2Found,
}: {
	collection?: CollectionView;
	onBack: () => void;
	onOpen: (key: string) => void;
	pack: PackView;
	packs: PackView[];
	progress?: ProgressEvent;
	tf2Found: boolean;
}) {
	const controls = usePackControls(pack, progress, tf2Found);
	const art = cardArt(pack.key);
	const mod = MODS[pack.key];
	const related = collection ? [] : relatedPacks(pack.key, packs);
	return (
		<>
			<DownloadFrame
				actions={<PackActions controls={controls} pack={pack} />}
				art={art}
				back={collection?.name}
				description={pack.description}
				files={<PackFiles pack={pack} />}
				icon={<PackIcon name={pack.name} pack={pack.key} />}
				live={
					<Live
						pack={pack}
						progress={progress}
						state={controls.state}
						waits={controls.waits}
					/>
				}
				name={pack.name}
				onBack={onBack}
				team={packTeam(pack.key)}
			>
				<PackFacts pack={pack} />
				{pack.key === WE_ARE_TITAN ? <ScreenshotsPanel /> : null}
				{collection ? (
					<DownloadPanel title={`Part of ${collection.name}`}>
						{/* The way back is the collection, so both go there. */}
						<button className="dl-part" onClick={onBack} type="button">
							<Logo
								art={art}
								icon={<PackIcon name={collection.name} pack={pack.key} />}
							/>
							<span>
								<b>{collection.name}</b>
								<small>{collectionFigures(collection)}</small>
							</span>
						</button>
					</DownloadPanel>
				) : null}
				{related.length > 0 ? (
					<DownloadPanel title="Goes with">
						{related.map((other) => (
							<button
								className="dl-part"
								key={other.key}
								onClick={() => onOpen(other.key)}
								type="button"
							>
								<Logo
									art={cardArt(other.key)}
									icon={<PackIcon name={other.name} pack={other.key} />}
								/>
								<span>
									<b>{other.name}</b>
									<small>{packFigures(other)}</small>
								</span>
							</button>
						))}
					</DownloadPanel>
				) : null}
				<DownloadPanel title="Where it goes">
					<p>
						{isPicturesPack(pack)
							? savedToNote(pack.folder ?? "your Pictures folder")
							: "Into TF2's custom folder, in a folder of its own. Uninstall removes only that folder."}
					</p>
				</DownloadPanel>
				{mod ? <ModPanels mod={mod} /> : null}
				{art && !mod ? <PictureCredits pack={pack} /> : null}
			</DownloadFrame>
			{controls.dialog}
		</>
	);
}

export function DownloadPage({
	collection,
	item,
	loading,
	lost,
	onBack,
	onOpen,
	packs,
	progress,
	tf2Found,
}: {
	/** The collection it is part of. */
	collection?: CollectionView;
	item: string;
	loading: boolean;
	/** The list couldn't be read from titan.tf. */
	lost: boolean;
	onBack: () => void;
	onOpen: (key: string) => void;
	packs: PackView[];
	progress: Partial<Record<string, ProgressEvent>>;
	tf2Found: boolean;
}) {
	const pack = packs.find((p) => p.key === item);
	if (pack) {
		return (
			<PackPage
				collection={collection}
				key={item}
				onBack={onBack}
				onOpen={onOpen}
				pack={pack}
				packs={packs}
				progress={progress[item]}
				tf2Found={tf2Found}
			/>
		);
	}
	return (
		<PageBody className="dl-page pt-6">
			<BackLink onBack={onBack} />
			{loading ? (
				<Skeleton className="aspect-[21/8] rounded-3xl" />
			) : (
				<p className="dl-empty">
					{lost
						? "This download shows here once titan.tf answers."
						: "This download is not on Titan any more."}
				</p>
			)}
		</PageBody>
	);
}
