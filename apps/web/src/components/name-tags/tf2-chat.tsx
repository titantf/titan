import { runsOfTag } from "@hype/contracts/name-tags";
import { cn } from "@hype/ui/lib/utils";
import { CrosshairIcon } from "lucide-react";
import type { ReactNode } from "react";

import type {
	ChatPrefix,
	NameDyes,
	NameTag,
	NameTags,
} from "@/components/name-tags/types";
import { HeartText } from "@/components/social/heart-text";

export type Team = "red" | "blu";

/** titan-chat's own colours (globals.sp: C_TEAM_RED, C_TEAM_BLU, C_WHITE). */
const TEAM_HEX: Record<Team, string> = { blu: "5885A2", red: "B8383B" };
const WHITE = "FFFFFF";

/** The four forms a chat line takes (say.sp), each with a sample message. */
const FORMS = [
	{ dead: false, say: "gg", teamOnly: false },
	{ dead: true, say: "nice shot", teamOnly: false },
	{ dead: false, say: "push the cart", teamOnly: true },
	{ dead: true, say: "spy behind us", teamOnly: true },
] as const;

/** TF2's chat font: bold Verdana with a hard drop shadow, on the game's dark. */
const PANEL =
	"rounded-lg bg-[#27231f] px-3 py-2.5 font-bold text-[#fbeccb] text-[13px] leading-[1.6] [font-family:Verdana,Tahoma,Geneva,sans-serif] [text-shadow:1px_1px_0_#000]";

function Ink({ children, hex }: { children: ReactNode; hex: string }) {
	return (
		<span style={{ color: `#${hex}` }}>
			{typeof children === "string" ? (
				<HeartText>{children}</HeartText>
			) : (
				children
			)}
		</span>
	);
}

/** The tag in its game colours, run by run (`runsOfTag`). */
const TagInk = ({ tag }: { tag: NameTag }) => (
	<>
		{runsOfTag(tag).map((run, index) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: runs never reorder
			<Ink hex={run.color || WHITE} key={index}>
				{run.text}
			</Ink>
		))}
	</>
);

export interface ChatLook {
	dyes?: NameDyes;
	name: string;
	prefix?: ChatPrefix | null;
	/** The tags game chat prints (after `gameChatFit`). */
	tags: NameTags;
	team: Team;
}

/** "Esquire Kettle Drum of Dustbowl" as titan-chat's Format_Name prints it. */
function ChatName({ dyes, name, tags, team }: ChatLook) {
	const dye = team === "red" ? dyes?.nameRed : dyes?.nameBlu;
	return (
		<>
			{tags.front ? (
				<>
					<TagInk tag={tags.front} />{" "}
				</>
			) : null}
			<Ink hex={dye || TEAM_HEX[team]}>{name}</Ink>
			{tags.back ? (
				<>
					{" "}
					<TagInk tag={tags.back} />
				</>
			) : null}
		</>
	);
}

/**
 * Game chat as TF2 draws it: the plain line, then "*DEAD*", "(TEAM)" and
 * both. `lines` shows only the first few (the picker has less room).
 */
export function Tf2Chat({
	children,
	className,
	lines = FORMS.length,
	look,
	phoneLines = lines,
}: {
	/** Drawn under the chat lines, inside the panel (the kill feed). */
	children?: ReactNode;
	className?: string;
	lines?: number;
	look: ChatLook;
	/** Fewer lines on a phone, where each one wraps. */
	phoneLines?: number;
}) {
	return (
		<div className={cn(PANEL, className)}>
			<ul aria-label="Your name in game chat">
				{FORMS.slice(0, lines).map((form, index) => (
					<li
						className={cn(
							"break-words",
							index >= phoneLines && "max-sm:hidden"
						)}
						key={form.say}
					>
						{form.dead ? "*DEAD*" : null}
						{form.teamOnly ? "(TEAM)" : null}
						{form.dead || form.teamOnly ? " " : null}
						{look.prefix ? (
							<>
								<Ink hex={look.prefix.color || WHITE}>{look.prefix.text}</Ink>
								<Ink hex={WHITE}> | </Ink>
							</>
						) : null}
						<ChatName {...look} />
						<Ink hex={WHITE}> : </Ink>
						<Ink hex={look.dyes?.chat || WHITE}>{form.say}</Ink>
					</li>
				))}
			</ul>
			{children}
		</div>
	);
}

/** One kill feed entry: `name` with the tags that fit (`scoreboardName`), in the team's colour. */
export function KillFeedLine({
	name,
	team,
	victim,
}: {
	name: string;
	team: Team;
	victim: string;
}) {
	const other: Team = team === "red" ? "blu" : "red";
	return (
		<p className="ml-auto flex w-fit max-w-full items-center gap-2 rounded bg-black/55 px-2 py-0.5 text-xs">
			<span className="sr-only">Kill feed:</span>
			<span className="truncate">
				<Ink hex={TEAM_HEX[team]}>{name}</Ink>
			</span>
			<CrosshairIcon aria-hidden className="size-3.5 shrink-0" />
			<span className="sr-only">killed</span>
			<span className="truncate">
				<Ink hex={TEAM_HEX[other]}>{victim}</Ink>
			</span>
		</p>
	);
}
