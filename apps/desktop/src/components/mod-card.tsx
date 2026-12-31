// One GameBanana mod on the Mods page, as a card, a row or a tile. The whole
// item opens its page; the button installs it when there is only one file to
// pick.
import { CheckIcon, DownloadIcon, XIcon } from "lucide-react";

import {
	cardFigures,
	type ModCard as Mod,
	type ModUpdate,
	modFigures,
	modKey,
	modStatus,
} from "../lib/gamebanana";
import type { CustomEntry } from "../lib/installs";
import { type PackState, packState, type Team } from "../lib/pack-look";
import { isActivePhase } from "../lib/queries";
import { timeAgo } from "../lib/time";
import type { ProgressEvent } from "../lib/types";
import type { ViewMode } from "../lib/view-mode";
import { DlButton, DownloadItem } from "./download-item";
import { ModPicture } from "./mod-picture";

const TEAMS: Team[] = ["red", "blu", "grn"];

/** A mod has no colour of its own: it keeps one of TF2's. */
export const modTeam = (id: number): Team => TEAMS[id % TEAMS.length] ?? "blu";

/** A tile has no room for the label a card and a row have. */
function CompactState({ state }: { state: PackState }) {
	if (state.kind === "installed") {
		return (
			<span className="dl-tick">
				<CheckIcon aria-label="Installed" role="img" />
			</span>
		);
	}
	return state.label ? (
		<span>{state.percent === null ? state.label : `${state.percent}%`}</span>
	) : null;
}

export function ModCard({
	entry,
	mod,
	onCancel,
	onInstall,
	onOpen,
	progress,
	starting,
	update,
	view,
}: {
	/** What `tf/custom` has of it. */
	entry: CustomEntry | undefined;
	mod: Mod;
	onCancel: () => void;
	onInstall: () => void;
	onOpen: () => void;
	progress: Partial<Record<string, ProgressEvent>>;
	/** Its files are being looked up. */
	starting: boolean;
	update: ModUpdate | undefined;
	view: ViewMode;
}) {
	const event = progress[modKey(mod.id)];
	const active = isActivePhase(event?.phase);
	const running = starting || active;
	const state = packState(
		{ status: modStatus(entry, update) },
		{ progress: event, queued: false, running }
	);
	const who = [mod.author, mod.category].filter(Boolean).join(" · ");
	const updated = `Updated ${timeAgo(mod.updated)}`;
	const figures = cardFigures(mod);
	return (
		<DownloadItem
			action={
				<>
					{view === "compact" ? <CompactState state={state} /> : null}
					{entry || running ? null : (
						<DlButton
							icon={<DownloadIcon />}
							iconOnly={view === "compact"}
							label="Install"
							name={`Install ${mod.name}`}
							onClick={onInstall}
						/>
					)}
					{active ? (
						<DlButton
							icon={<XIcon />}
							iconOnly={view !== "list"}
							label="Cancel"
							look="ghost"
							name={`Cancel ${mod.name}`}
							onClick={onCancel}
						/>
					) : null}
				</>
			}
			art={null}
			cover={<ModPicture url={mod.picture} />}
			description={`${who} · ${updated}`}
			lines={view === "list" ? modFigures(mod) : [figures, updated]}
			meta={view === "list" ? figures : who}
			name={mod.name}
			onOpen={onOpen}
			state={state}
			team={modTeam(mod.id)}
			view={view}
		/>
	);
}
