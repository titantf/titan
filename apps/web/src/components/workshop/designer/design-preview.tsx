/**
 * The live preview of a designed item, per kind: chat lines in the shared
 * TF2 chat renderer, the target HUD for a Hud Title, the card for a Death
 * Card. The Item Designer feeds it the state being edited; the submission
 * page feeds it the stored design. No hooks: it renders on the server too.
 */

import { renderEffectTemplate } from "@hype/contracts/item-effect-functions";
import type {
	DesignerKind,
	DesignerKindId,
} from "@hype/contracts/workshop-designer";
import { decodeTagText } from "@hype/contracts/workshop-tags";
import type { ReactNode } from "react";

import { readableColor } from "@/lib/name-color";
import type { ChatTeam } from "./chat-colors";
import {
	cssHex,
	TEAM_LABEL,
	TF2_BLU,
	TF2_CARD_NAME,
	TF2_RED,
	TF2_WHITE,
} from "./chat-colors";
import { DeathCard, TargetHud } from "./game-scenes";
import type { ChatLook } from "./tf2-chat";
import {
	Ink,
	StripNote,
	Tf2ChatLine,
	Tf2ChatStrip,
	Tf2ServerLine,
} from "./tf2-chat";

/** The designed values a preview reads (hex colours without `#`). */
export interface PreviewValues {
	color: string;
	dyeBlu: string;
	dyeRed: string;
	tagAfterName: boolean;
	/** A Name Tag's text with its colour codes, or a text kind's line. */
	tagText: string;
}

interface PreviewProps {
	kind: DesignerKind;
	name: string;
	v: PreviewValues;
}

const TEAMS: ChatTeam[] = ["red", "blu"];
const SAMPLE = "gg, nice shot";

/**
 * A message with `{name}` and `{team}` filled in by the game's own
 * `renderEffectTemplate`: the whole line in the item's colour, as
 * `titan-chat/item-messages.sp` prints it.
 */
function Template({
	color,
	name,
	team,
	text,
}: {
	color: string;
	name: string;
	team: ChatTeam | null;
	text: string;
}) {
	const line = renderEffectTemplate(text, {
		name,
		team: team ? TEAM_LABEL[team] : undefined,
	});
	return (
		<Tf2ServerLine>
			<Ink color={color}>{line}</Ink>
		</Tf2ServerLine>
	);
}

/** How the website shows the same colours next to a name (both themes). */
function OnTheWebsite({ children }: { children: ReactNode }) {
	return (
		<div className="rounded-xl bg-tint px-3 py-2.5">
			<p className="font-display font-extrabold text-[11px] text-muted-foreground uppercase tracking-wide">
				On the website
			</p>
			<p className="mt-1 break-words font-medium text-sm">{children}</p>
		</div>
	);
}

/** A colour as the site draws it: adjusted to stay readable in both themes. */
const site = (hex: string) => ({ color: readableColor(`#${hex}`) });

function TagPreview({ name, v }: PreviewProps) {
	const segments = decodeTagText(v.tagText, v.color || TF2_WHITE);
	const look: ChatLook = { tag: { afterName: v.tagAfterName, segments } };
	const tag = segments.map((s, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: positional runs of one string
		<span key={i} style={site(s.color)}>
			{s.text}
		</span>
	));
	return (
		<>
			<Tf2ChatStrip>
				{TEAMS.map((team) => (
					<Tf2ChatLine
						key={team}
						look={look}
						message={SAMPLE}
						name={name}
						team={team}
					/>
				))}
				<Tf2ChatLine
					dead
					look={look}
					message="push the cart"
					name={name}
					team="red"
					teamOnly
				/>
			</Tf2ChatStrip>
			<OnTheWebsite>
				{v.tagAfterName ? `${name} ` : null}
				{tag}
				{v.tagAfterName ? null : ` ${name}`}
			</OnTheWebsite>
		</>
	);
}

function NameDyePreview({ name, v }: PreviewProps) {
	const red = v.dyeRed || TF2_RED;
	const blu = v.dyeBlu || TF2_BLU;
	return (
		<>
			<Tf2ChatStrip>
				<Tf2ChatLine
					look={{ nameColor: red }}
					message="on RED"
					name={name}
					team="red"
				/>
				<Tf2ChatLine
					look={{ nameColor: blu }}
					message="on BLU"
					name={name}
					team="blu"
				/>
				<Tf2ChatLine
					dead
					look={{ nameColor: blu }}
					message="medic!"
					name={name}
					team="blu"
					teamOnly
				/>
			</Tf2ChatStrip>
			<OnTheWebsite>
				<span style={site(red)}>{name}</span> on RED,{" "}
				<span style={site(blu)}>{name}</span> on BLU
			</OnTheWebsite>
		</>
	);
}

function ChatDyePreview({ name, v }: PreviewProps) {
	return (
		<>
			<Tf2ChatStrip>
				{TEAMS.map((team) => (
					<Tf2ChatLine
						key={team}
						look={{ messageColor: v.color }}
						message={SAMPLE}
						name={name}
						team={team}
					/>
				))}
			</Tf2ChatStrip>
			<OnTheWebsite>
				{name}: <span style={site(v.color || TF2_WHITE)}>{SAMPLE}</span>
			</OnTheWebsite>
		</>
	);
}

function DividerPreview({ name, v }: PreviewProps) {
	const text = v.tagText.trim();
	const look: ChatLook = { divider: text ? { color: v.color, text } : null };
	return (
		<Tf2ChatStrip>
			<StripNote>With your item</StripNote>
			{TEAMS.map((team) => (
				<Tf2ChatLine
					key={team}
					look={look}
					message={SAMPLE}
					name={name}
					team={team}
				/>
			))}
			<StripNote>Without it</StripNote>
			<Tf2ChatLine message={SAMPLE} name={name} team="red" />
		</Tf2ChatStrip>
	);
}

function JoinLeavePreview({ kind, name, v }: PreviewProps) {
	const stock =
		kind.id === "join-message"
			? `${name} has joined the game`
			: `${name} left the game (Disconnect by user.)`;
	return (
		<Tf2ChatStrip>
			<StripNote>With your item</StripNote>
			<Template
				color={v.color}
				name={name}
				team={null}
				text={v.tagText.trim()}
			/>
			<StripNote>Without it</StripNote>
			<Tf2ServerLine>{stock}</Tf2ServerLine>
		</Tf2ChatStrip>
	);
}

function JoinTeamPreview({ name, v }: PreviewProps) {
	return (
		<Tf2ChatStrip>
			<StripNote>With your item</StripNote>
			{TEAMS.map((team) => (
				<Template
					color={v.color}
					key={team}
					name={name}
					team={team}
					text={v.tagText.trim()}
				/>
			))}
			<StripNote>Without it</StripNote>
			<Tf2ServerLine>{`${name} joined team RED`}</Tf2ServerLine>
		</Tf2ChatStrip>
	);
}

function StateTagPreview({ kind, name, v }: PreviewProps) {
	const dead = kind.id === "dead-tag";
	const team: ChatTeam = dead ? "red" : "spec";
	const own = { color: v.color, text: v.tagText.trim() };
	return (
		<Tf2ChatStrip>
			<StripNote>With your item</StripNote>
			<Tf2ChatLine
				dead={dead}
				look={dead ? { deadTag: own } : { specTag: own }}
				message={SAMPLE}
				name={name}
				team={team}
			/>
			<StripNote>Without it</StripNote>
			<Tf2ChatLine dead={dead} message={SAMPLE} name={name} team={team} />
		</Tf2ChatStrip>
	);
}

function HudTitlePreview({ name, v }: PreviewProps) {
	return (
		<TargetHud
			color={cssHex(v.color, TF2_WHITE)}
			name={name}
			title={v.tagText.trim()}
		/>
	);
}

function DeathCardPreview({ name, v }: PreviewProps) {
	const quote = v.tagText.trim();
	return (
		<>
			<DeathCard color={cssHex(v.color, TF2_WHITE)} name={name} quote={quote} />
			<Tf2ChatStrip label="In their chat, when their target HUD is off">
				<Tf2ServerLine>
					<Ink color={TF2_CARD_NAME}>{`${name}:`}</Ink>{" "}
					<Ink color={v.color || TF2_WHITE}>{quote}</Ink>
				</Tf2ServerLine>
			</Tf2ChatStrip>
		</>
	);
}

/** One preview per kind. Sound kinds have none: their preview is the player. */
const PREVIEWS: Partial<
	Record<DesignerKindId, (props: PreviewProps) => ReactNode>
> = {
	"chat-dye": ChatDyePreview,
	"dead-tag": StateTagPreview,
	"death-card": DeathCardPreview,
	"hud-title": HudTitlePreview,
	"join-message": JoinLeavePreview,
	"join-team-message": JoinTeamPreview,
	"leave-message": JoinLeavePreview,
	"name-dye": NameDyePreview,
	"name-tag": TagPreview,
	"prefix-divider": DividerPreview,
	"spectator-tag": StateTagPreview,
};

/** Everything a player sees of a designed item, for its kind. */
export function DesignPreview({
	kind,
	playerName = "Player",
	values,
}: {
	kind: DesignerKind;
	playerName?: string;
	values: PreviewValues;
}) {
	const Preview = PREVIEWS[kind.id];
	if (!Preview) {
		return null;
	}
	return (
		<div className="space-y-3">
			<Preview kind={kind} name={playerName} v={values} />
		</div>
	);
}
