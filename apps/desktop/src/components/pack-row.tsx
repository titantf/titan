// One content pack on the Downloads page: a picture card, a list row or a
// compact tile with the one thing to do next (Install, Update, Cancel). The
// rest is in its menu and on its own page (pages/pack.tsx).
import { PackIcon } from "@hype/ui/components/pack-icon";
import {
	CheckIcon,
	DownloadIcon,
	EllipsisIcon,
	PowerIcon,
	RefreshCwIcon,
	XIcon,
} from "lucide-react";

import { packFigures, packSize, packTeam, sizeText } from "../lib/pack-look";
import { cardArt } from "../lib/pictures-art";
import type { PackView, ProgressEvent } from "../lib/types";
import type { ViewMode } from "../lib/view-mode";
import { menuKeys, useContextMenu } from "./context-menu";
import { DlButton, DownloadItem } from "./download-item";
import {
	openMenuFrom,
	type PackControls,
	usePackControls,
} from "./pack-controls";

/** What a pack that is neither running nor waiting offers. */
function IdleAction({
	controls: { canFetch, on },
	compact,
	pack,
}: {
	controls: PackControls;
	compact: boolean;
	pack: PackView;
}) {
	if (pack.status === "outdated" || pack.status === "not_installed") {
		const update = pack.status === "outdated";
		return (
			<DlButton
				disabled={!canFetch}
				icon={update ? <RefreshCwIcon /> : <DownloadIcon />}
				iconOnly={compact}
				label={update ? "Update" : "Install"}
				look={update ? "brand" : "soft"}
				name={`${pack.name}: ${update ? "update" : "install"}`}
				onClick={on.install}
			/>
		);
	}
	if (pack.status === "disabled") {
		return (
			<DlButton
				icon={<PowerIcon />}
				iconOnly={compact}
				label="Turn on"
				name={`${pack.name}: turn on`}
				onClick={on.turnOn}
			/>
		);
	}
	if (compact && pack.status === "installed") {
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
			name={`${pack.name}: more`}
			onClick={openMenuFrom}
		/>
	);
}

function PackAction({
	controls,
	pack,
	view,
}: {
	controls: PackControls;
	pack: PackView;
	view: ViewMode;
}) {
	const { on, state } = controls;
	const compact = view === "compact";
	if (state.kind === "running" || state.kind === "waiting") {
		return (
			<>
				{compact ? (
					<span>
						{state.kind === "waiting" || state.percent === null
							? state.label
							: `${state.percent}%`}
					</span>
				) : null}
				<DlButton
					icon={<XIcon />}
					iconOnly={compact}
					label="Cancel"
					name={`${pack.name}: cancel`}
					onClick={on.cancel}
				/>
			</>
		);
	}
	return <IdleAction compact={compact} controls={controls} pack={pack} />;
}

export function PackRow({
	big,
	inside,
	onOpen,
	pack,
	progress,
	tf2Found,
	view,
}: {
	big?: boolean;
	/** What it holds, said instead of how many files. */
	inside?: string;
	onOpen: (key: string) => void;
	pack: PackView;
	progress?: ProgressEvent;
	tf2Found: boolean;
	view: ViewMode;
}) {
	const controls = usePackControls(pack, progress, tf2Found);
	const menuFor = useContextMenu();
	return (
		<>
			<DownloadItem
				action={<PackAction controls={controls} pack={pack} view={view} />}
				art={cardArt(pack.key)}
				big={big && view === "grid"}
				className="ln-pack"
				description={pack.description}
				hint={controls.waits}
				icon={<PackIcon name={pack.name} pack={pack.key} />}
				meta={
					inside ? `${inside} · ${sizeText(packSize(pack))}` : packFigures(pack)
				}
				name={pack.name}
				note={controls.state.kind === "failed" ? progress?.message : null}
				onContextMenu={menuFor(controls.menu, pack.name)}
				onKeyDown={menuKeys(controls.menu)}
				onOpen={() => onOpen(pack.key)}
				state={controls.state}
				team={packTeam(pack.key)}
				view={view}
			/>
			{controls.dialog}
		</>
	);
}
