// One GameBanana mod's own page (#downloads/mods/<id>): its pictures, what
// its author says, its files, and everything that can be done with it.
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import {
	DownloadIcon,
	ExternalLinkIcon,
	FilesIcon,
	FolderOpenIcon,
	PowerIcon,
	RefreshCwIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { BackLink, DownloadPanel } from "../components/download-frame";
import { DlButton, StateChip } from "../components/download-item";
import { HudWindow } from "../components/hud-window";
import { LoadError } from "../components/load-error";
import { modTeam } from "../components/mod-card";
import { ModPicture } from "../components/mod-picture";
import { PageBody } from "../components/page";
import { formatNumber, formatNumberFull } from "../lib/format";
import {
	type ModPage as Mod,
	type ModFile,
	modKey,
	modStatus,
} from "../lib/gamebanana";
import { hudIsOn } from "../lib/huds";
import type { CustomEntry } from "../lib/installs";
import {
	modQuery,
	useInstalledMods,
	useModInstall,
	useModUpdates,
} from "../lib/mod-install";
import { packState, sizeText } from "../lib/pack-look";
import {
	isActivePhase,
	keys,
	useCommand,
	useContentProgress,
} from "../lib/queries";
import { formatDate, timeAgo, useTimeZone } from "../lib/time";
import { Live } from "./pack";

const CHANGED = [keys.custom, keys.content];

/** Turn on, turn off, show and remove what is in `tf/custom`. */
function InstalledActions({
	entry,
	name,
}: {
	entry: CustomEntry;
	name: string;
}) {
	const [removing, setRemoving] = useState(false);
	const toggle = useCommand("set_custom_entry_enabled", CHANGED);
	const use = useCommand("use_hud", CHANGED);
	// Not in `mutate`: this bar is gone once the list says so.
	const remove = useCommand("delete_custom_entry", CHANGED, {
		success: () => `Removed ${name}.`,
	});
	const show = useCommand("open_custom_folder");
	const at = { enabled: entry.enabled, name: entry.name };
	const turn = () => {
		// TF2 uses one HUD at a time, so the others make room.
		if (entry.contentType === "hud" && !entry.enabled) {
			use.mutate(at, {
				onSuccess: (others) => toast.success(hudIsOn(name, others)),
			});
			return;
		}
		toggle.mutate(
			{ enabled: !entry.enabled, name: entry.name },
			{
				onSuccess: () =>
					toast.success(`${name} is ${entry.enabled ? "off" : "on"}.`),
			}
		);
	};
	return (
		<>
			<DlButton
				icon={<FolderOpenIcon />}
				iconOnly
				label="Show in folder"
				look="ghost"
				onClick={() => show.mutate(at)}
			/>
			<DlButton
				busy={remove.isPending}
				icon={<Trash2Icon />}
				iconOnly
				label="Remove"
				look="ghost"
				onClick={() => setRemoving(true)}
			/>
			<DlButton
				big
				busy={toggle.isPending || use.isPending}
				icon={<PowerIcon />}
				label={entry.enabled ? "Turn off" : "Turn on"}
				look={entry.enabled ? "soft" : "brand"}
				onClick={turn}
			/>
			<HudWindow
				onOpenChange={setRemoving}
				open={removing}
				plan={{
					about: "TF2 stops using it the next time the game starts.",
					action: "Remove",
					checks: [
						{
							text: "You can install it again from here. Changes you made to its files are gone.",
							title: `Deletes ${formatNumberFull(entry.fileCount)} file${entry.fileCount === 1 ? "" : "s"}, ${sizeText(entry.size)}`,
							tone: "stop",
						},
					],
					danger: true,
					run: () => remove.mutate(at),
					title: `Remove ${name}`,
				}}
			/>
		</>
	);
}

function Facts({ mod }: { mod: Mod }) {
	const zone = useTimeZone();
	const facts: [name: string, value: string, words?: boolean][] = [
		["Downloads", formatNumber(mod.downloads)],
		["Likes", formatNumber(mod.likes)],
		["Added", formatDate(mod.added * 1000, zone), true],
		["Updated", formatDate(mod.updated * 1000, zone), true],
		["Version", mod.version, true],
	];
	return (
		<DownloadPanel title="About this mod">
			<dl className="dl-facts">
				{facts
					.filter(([, value]) => value)
					.map(([name, value, words]) => (
						<div data-words={words ? "" : undefined} key={name}>
							<dt>{name}</dt>
							<dd>{value}</dd>
						</div>
					))}
			</dl>
		</DownloadPanel>
	);
}

function FileRow({ action, file }: { action: ReactNode; file: ModFile }) {
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-accent px-4 py-3">
			<div className="min-w-0 flex-1 basis-56">
				<h3 className="break-words font-semibold text-sm [overflow-wrap:anywhere]">
					{file.name}
				</h3>
				<p>
					{[
						sizeText(file.size),
						`${formatNumber(file.downloads)} download${file.downloads === 1 ? "" : "s"}`,
						`added ${timeAgo(file.added)}`,
					].join(" · ")}
				</p>
				{file.clean ? null : (
					<p>
						GameBanana hasn't cleared this file as safe, so Titan doesn't
						install it.
					</p>
				)}
			</div>
			{action}
		</li>
	);
}

function Details({ mod, onBack }: { mod: Mod; onBack: () => void }) {
	const { id, name } = mod;
	const files = useRef<HTMLElement>(null);
	const { start } = useModInstall();
	const link = useCommand("open_link");
	const cancel = useCommand("cancel_content_operation");
	const [starting, setStarting] = useState(false);
	const entry = useInstalledMods().get(id);
	const update = useModUpdates(Boolean(entry)).find((u) => u.id === id);
	const progress = useContentProgress()[modKey(id)];
	const running = starting || isActivePhase(progress?.phase);
	const state = packState(
		{ status: modStatus(entry, update) },
		{ progress, queued: false, running }
	);
	const install = async (fileId: number) => {
		setStarting(true);
		await start({ id, name }, fileId);
		setStarting(false);
	};
	const clean = mod.files.filter((file) => file.clean);
	const only = mod.files.length === 1 ? clean[0]?.id : undefined;
	const next = entry ? update?.fileId : only;
	const [cover, ...shots] = mod.pictures;

	const main = () => {
		if (running) {
			return (
				<DlButton
					big
					icon={<XIcon />}
					label="Cancel"
					onClick={() => cancel.mutate({ key: modKey(id) })}
				/>
			);
		}
		if (clean.length === 0 || (entry && !update)) {
			return null;
		}
		return next ? (
			<DlButton
				big
				icon={entry ? <RefreshCwIcon /> : <DownloadIcon />}
				label={entry ? "Update" : "Install"}
				look="brand"
				onClick={() => install(next)}
			/>
		) : (
			<DlButton
				big
				icon={<FilesIcon />}
				label="Pick a file"
				look="brand"
				onClick={() => {
					files.current?.scrollIntoView({ block: "center" });
					files.current?.focus({ preventScroll: true });
				}}
			/>
		);
	};
	const fileAction = (file: ModFile) => {
		if (entry?.source?.fileId === file.id) {
			return <span className="font-semibold text-sm">Installed</span>;
		}
		return file.clean ? (
			<DlButton
				disabled={running}
				icon={<DownloadIcon />}
				label="Install"
				name={`Install ${file.name}`}
				onClick={() => install(file.id)}
			/>
		) : null;
	};

	return (
		<div data-team={modTeam(id)}>
			<BackLink onBack={onBack} to="Mods" />
			<div className="dl-hero">
				<ModPicture blank={null} url={cover} />
				<div className="dl-scrim" />
				<div className="dl-hero-in">
					<div className="dl-grow">
						<h1 className="dl-title [overflow-wrap:anywhere]">{name}</h1>
						<p>
							{[mod.author ? `By ${mod.author}` : "", mod.category]
								.filter(Boolean)
								.join(" · ")}
						</p>
					</div>
					<div className="dl-acts flex-wrap">
						<StateChip state={state} />
						{entry && !running ? (
							<InstalledActions entry={entry} name={name} />
						) : null}
						{main()}
					</div>
				</div>
			</div>
			<Live pack={mod} progress={progress} state={state} />
			<div className="dl-cols" data-bare={shots.length === 0 ? "" : undefined}>
				{shots.length > 0 ? (
					<div className="dl-shots">
						{shots.map((url, i) => (
							<ModPicture
								alt={`${name}, ${i + 2} of ${mod.pictures.length}`}
								blank={null}
								key={url}
								url={url}
							/>
						))}
					</div>
				) : null}
				<div className="dl-side">
					<Facts mod={mod} />
					<DownloadPanel title="Made by">
						<p>{mod.author || "Its author didn't give a name."}</p>
						<p className="mt-1 mb-3">
							{mod.licenceName || mod.licence
								? `Licence: ${mod.licenceName || mod.licence}`
								: "No licence given."}
						</p>
						<DlButton
							icon={<ExternalLinkIcon />}
							label="Open on GameBanana"
							onClick={() => link.mutate({ url: mod.url })}
						/>
					</DownloadPanel>
				</div>
			</div>
			<section
				aria-label="Files"
				className="dl-panel dl-files outline-none"
				ref={files}
				tabIndex={-1}
			>
				<h2>Files</h2>
				{entry && mod.files.length > 1 ? (
					<p className="mb-3">
						One file of a mod is installed at a time. Another one takes its
						place.
					</p>
				) : null}
				{mod.files.length > 0 ? (
					<ul className="space-y-2">
						{mod.files.map((file) => (
							<FileRow action={fileAction(file)} file={file} key={file.id} />
						))}
					</ul>
				) : (
					<p>Its author hasn't put up a file.</p>
				)}
			</section>
			{mod.description ? (
				<section aria-label="Description" className="dl-panel dl-files">
					<h2>Description</h2>
					<p className="selectable whitespace-pre-line">{mod.description}</p>
				</section>
			) : null}
		</div>
	);
}

export function ModPage({ id, onBack }: { id: number; onBack: () => void }) {
	const query = useQuery(modQuery(id));
	const { data, error } = query;
	return (
		<PageBody className="dl-page pt-6">
			{data ? (
				<Details mod={data} onBack={onBack} />
			) : (
				<>
					<BackLink onBack={onBack} to="Mods" />
					{error ? (
						<LoadError
							error={error}
							query={query}
							title="This mod didn't load"
						/>
					) : (
						<Skeleton className="h-72 rounded-3xl" />
					)}
				</>
			)}
		</PageBody>
	);
}
