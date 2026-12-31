// One GameBanana sound on the Hit and kill sounds page: listen to it, open
// its page there, or use it in TF2.
import { DownloadIcon, ExternalLinkIcon, XIcon } from "lucide-react";

import { formatNumber } from "../lib/format";
import { packState } from "../lib/pack-look";
import { isActivePhase, useCommand } from "../lib/queries";
import {
	KINDS,
	NOUN,
	SOUND_KEY,
	type SoundCard,
	type SoundKind,
	TITLE,
} from "../lib/sounds";
import { timeAgo } from "../lib/time";
import type { ProgressEvent } from "../lib/types";
import { DlButton, StateBar, StateChip } from "./download-item";
import { ListenButton } from "./listen-button";
import { modTeam } from "./mod-card";

/** The use of the list it is in comes first. */
const USES: Record<SoundKind, readonly SoundKind[]> = {
	hit: KINDS,
	kill: ["kill", "hit"],
};

/** On its way into TF2: how far it is, and Cancel. */
function OnItsWay({
	event,
	kind,
	sound,
}: {
	event: ProgressEvent | undefined;
	kind: SoundKind;
	sound: SoundCard;
}) {
	const cancel = useCommand("cancel_content_operation");
	const state = packState(
		{ status: "not_installed" },
		{ progress: event, queued: false, running: true }
	);
	return (
		<>
			<StateChip state={state} />
			{isActivePhase(event?.phase) ? (
				<DlButton
					icon={<XIcon />}
					label="Cancel"
					look="ghost"
					name={`Cancel ${sound.name}`}
					onClick={() => cancel.mutate({ key: SOUND_KEY[kind] })}
				/>
			) : null}
			<div className="basis-full">
				<StateBar name={sound.name} state={state} />
			</div>
		</>
	);
}

export function SoundRow({
	busy,
	list,
	onUse,
	progress,
	sound,
	used,
}: {
	/** The sound of each kind that is on its way in. */
	busy: Partial<Record<SoundKind, number>>;
	/** The list it is in. */
	list: SoundKind;
	onUse: (kind: SoundKind) => void;
	progress: Partial<Record<string, ProgressEvent>>;
	sound: SoundCard;
	/** What it is used as already. */
	used: readonly SoundKind[];
}) {
	const link = useCommand("open_link");
	const coming = KINDS.find((kind) => busy[kind] === sound.id);
	const { author, likes, name } = sound;
	return (
		<li
			className="dl-item dl-sound flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-2xl px-3 py-2.5"
			data-team={modTeam(sound.id)}
		>
			<ListenButton
				id={`list:${sound.id}`}
				name={name}
				source={sound.preview}
			/>
			<div className="min-w-44 flex-1">
				<h3 className="dl-name line-clamp-2" title={name}>
					{name}
				</h3>
				<p className="dl-meta">
					{[
						author && `by ${author}`,
						`${formatNumber(likes)} like${likes === 1 ? "" : "s"}`,
						// One word to the line break: no lone "ago" on a second line.
						timeAgo(sound.added).replace(" ", "\u00a0"),
					]
						.filter(Boolean)
						.join(" · ")}
				</p>
			</div>
			<DlButton
				icon={<ExternalLinkIcon />}
				iconOnly
				label="Open on GameBanana"
				look="ghost"
				name={`${name}: open on GameBanana`}
				onClick={() => link.mutate({ url: sound.url })}
			/>
			{coming ? (
				<OnItsWay
					event={progress[SOUND_KEY[coming]]}
					kind={coming}
					sound={sound}
				/>
			) : (
				USES[list].map((kind) =>
					used.includes(kind) ? (
						<StateChip
							key={kind}
							state={{ kind: "installed", label: TITLE[kind], percent: null }}
						/>
					) : (
						<DlButton
							disabled={busy[kind] !== undefined}
							icon={<DownloadIcon />}
							key={kind}
							label={`Use as ${NOUN[kind]}`}
							look={kind === list ? "soft" : "ghost"}
							name={`Use as ${NOUN[kind]}: ${name}`}
							onClick={() => onUse(kind)}
						/>
					)
				)
			)}
		</li>
	);
}
