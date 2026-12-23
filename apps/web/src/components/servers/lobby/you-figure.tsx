"use client";

import { ChevronLeftIcon, ChevronRightIcon, RadioIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PlayerName } from "@/components/flair/player-name";
import { useMyFlair } from "@/components/flair/use-my-flair";
import { PlayerRole } from "@/components/player/player-level";
import { LevelBadge } from "@/components/progression/level-badge";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { WornLook3D } from "@/components/worn-look/worn-look-3d";
import { CLASS_NAME, TeamToggle } from "@/components/worn-look/worn-look-stage";
import type { TfClass } from "@/lib/class-avatar";

import { ClassPortrait } from "./class-portrait";
import {
	type LobbyLook,
	type LobbyTeam,
	lobbyModels,
	stepClass,
} from "./lobby-look";

/** The signed-in player as the lobby shows them. */
export interface LobbyMe {
	level: number;
	name: string;
	nameColor: string | null;
	plus: boolean;
	rebirths?: number;
	steamId: string;
}

const TEAM_LABEL: Record<LobbyTeam, string> = { blu: "BLU", red: "RED" };

/** Name, level, role symbol and the equipped nameplate and name style. */
function Nameplate({ me }: { me: LobbyMe }) {
	const { mine } = useMyFlair();
	return (
		<p className="flex flex-wrap items-center justify-center gap-2">
			<RebirthMark count={me.rebirths} size="md" />
			<LevelBadge kind="career" level={me.level} size={30} />
			<PlayerName
				className="font-display font-extrabold text-3xl uppercase leading-none md:text-4xl"
				flair={mine.data?.equipped}
				nameColor={me.nameColor}
				steamId={me.steamId}
			>
				{me.name}
			</PlayerName>
			<PlayerRole steamId={me.steamId} />
		</p>
	);
}

/** Previous class, the class name, next class (as the Wardrobe's stage). */
function ClassStepper({
	tfClass,
	onChange,
}: {
	tfClass: TfClass;
	onChange: (tfClass: TfClass) => void;
}) {
	return (
		<span className="worn-stage-row worn-stage-stepper">
			<button
				aria-label="Previous class"
				className="worn-chip worn-chip-icon"
				onClick={() => onChange(stepClass(tfClass, -1))}
				type="button"
			>
				<ChevronLeftIcon aria-hidden="true" className="size-4" />
			</button>
			<span aria-live="polite" className="worn-stage-class" role="status">
				{CLASS_NAME[tfClass]}
			</span>
			<button
				aria-label="Next class"
				className="worn-chip worn-chip-icon"
				onClick={() => onChange(stepClass(tfClass, 1))}
				type="button"
			>
				<ChevronRightIcon aria-hidden="true" className="size-4" />
			</button>
		</span>
	);
}

/**
 * YOU, in the middle of the lobby: the player's own class as a live 3D
 * figure in their team colours, swaying on a lit disc, turned by dragging.
 * It shares one WebGL context with the squad beside it. Without the
 * converted models, while the model loads, or when WebGL fails, the class
 * portrait stands in the same place. Under the feet: the name with
 * level, Titan+ and nameplate, then the class stepper and RED/BLU; while the
 * player is in game, a chip says where, and the game's class and team show.
 * Signed out: a stock class and the sign-in button. `children` go under
 * it all (the phone's row of squad faces).
 */
export function YouFigure({
	look,
	me,
	live3d,
	playingOn,
	onClass,
	onTeam,
	children,
}: {
	look: LobbyLook;
	me: LobbyMe | null;
	/** The converted models are served here (TF2_ASSETS_DIR is set). */
	live3d: boolean;
	/** The server the player is in game on right now. */
	playingOn: string | null;
	onClass: (tfClass: TfClass) => void;
	onTeam: (team: LobbyTeam) => void;
	/** Under the nameplate (the phone's row of squad faces). */
	children?: ReactNode;
}) {
	const models = live3d ? lobbyModels(look) : null;
	const who = me ? "Your" : "A";
	const label = `${who} ${CLASS_NAME[look.class]}, ${TEAM_LABEL[look.team]}`;
	// Without 3D, and while the model loads: the class portrait.
	const picture = <ClassPortrait team={look.team} tfClass={look.class} />;
	return (
		<div className="lobby-you" data-team={look.team}>
			<div className="lobby-you-figure">
				<span aria-hidden="true" className="lobby-floor" />
				{models ? (
					<WornLook3D
						className="lobby-you-model"
						fallback={picture}
						label={`${label}, 3D model. Drag to turn.`}
						models={models}
						shared
						turn="sway"
					/>
				) : (
					<span aria-label={label} className="lobby-you-model" role="img">
						{picture}
					</span>
				)}
			</div>
			<div className="lobby-you-plate">
				{me ? (
					<Nameplate me={me} />
				) : (
					<SteamSignInButton
						className="lobby-sign-in"
						label="Sign in with Steam to take your place"
						shortLabel="Sign in to take your place"
						size="lg"
					/>
				)}
				{playingOn ? (
					<span className="lobby-chip">
						<RadioIcon aria-hidden="true" className="size-3.5" />
						On {playingOn} now
					</span>
				) : (
					<span className="lobby-you-controls">
						<ClassStepper onChange={onClass} tfClass={look.class} />
						<span className="worn-stage-row">
							<TeamToggle onChange={onTeam} team={look.team} />
						</span>
					</span>
				)}
				{children}
			</div>
		</div>
	);
}
