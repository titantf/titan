import { guildLevel } from "@hype/contracts/guilds-rules";
import { weekEnd } from "@hype/contracts/guilds-week";
import dynamic from "next/dynamic";
import type { GuildHq, HqActions } from "../types";
import { ActivityLog } from "./activity-log";
import {
	activityBeside,
	panelPlacement,
	type ShownPanels,
} from "./hq-placement";
import { MemberRoster } from "./member-roster";
import { canLead, weekMembers } from "./member-week";

/*
 * Panels only some viewers get: the rival and the trophies as a member, the
 * others once the guild's week runs. Each is a chunk of its own and still
 * renders on the server.
 */
const LevelCard = dynamic(() =>
	import("./level-card").then((m) => m.LevelCard)
);
const MembersBoard = dynamic(() =>
	import("./members-board").then((m) => m.MembersBoard)
);
const OfficerTools = dynamic(() =>
	import("./officer-tools").then((m) => m.OfficerTools)
);
const RivalCard = dynamic(() =>
	import("./rival-card").then((m) => m.RivalCard)
);
const TrophyShelf = dynamic(() =>
	import("./trophy-shelf").then((m) => m.TrophyShelf)
);

/**
 * The HQ's lower panels: the members, then the rival, the level, the
 * trophies, the log and the officer tools when the guild weekly system has
 * sent them. Without a member week the members are ranked by their XP.
 * The rival and the trophies come from their own read (rivals.ts on the
 * server) and stand without the rest of the weekly system or guild levels.
 */
export function HqPanels({
	actions,
	hq,
	logHref,
	manageHref,
	nowMs,
	onOpenPick,
}: {
	actions?: HqActions;
	hq: GuildHq;
	/** The page with the whole guild log. */
	logHref?: string | null;
	manageHref: string;
	nowMs: number;
	onOpenPick: () => void;
}) {
	const { activity, contracts, guild, offer, rival, trophies, week } = hq;
	const weekEndsAt = week?.endsAt ?? new Date(weekEnd(nowMs)).toISOString();
	const { guildXp: xp } = guild;
	const level = xp === undefined ? null : guildLevel(xp).level;
	const members = weekMembers(hq.members);
	const viewerId = hq.viewer?.userId;
	// Without contracts the only tool left is the header's manage button.
	const tools =
		canLead(hq.viewer?.rank) && actions && contracts && offer !== undefined
			? { actions, contracts, offer }
			: null;
	const panels: ShownPanels = {
		activity: activity !== undefined,
		level: level !== null,
		rival: rival !== undefined,
		tools: tools !== null,
		trophies: trophies !== undefined,
	};
	const place = panelPlacement(panels);
	return (
		// Phone order is the source order; the desktop grid places each.
		<div className="grid gap-4 lg:grid-cols-3">
			{rival === undefined ? null : (
				<RivalCard
					className={place.rival}
					flag={guild}
					nowMs={nowMs}
					own={hq.viewer !== null}
					picked={hq.rivalPicked}
					rival={rival}
					weekEndsAt={weekEndsAt}
				/>
			)}
			{members ? (
				<MembersBoard
					className={place.members}
					members={members}
					nowMs={nowMs}
					viewerId={viewerId}
				/>
			) : (
				<MemberRoster
					className={place.members}
					members={hq.members}
					seats={guild.seats}
					viewerId={viewerId}
				/>
			)}
			{xp === undefined ? null : (
				<LevelCard className={place.level} flag={guild} xp={xp} />
			)}
			{trophies ? (
				<TrophyShelf
					className={place.trophies}
					flag={guild}
					level={level}
					trophies={trophies}
				/>
			) : null}
			{activity ? (
				<ActivityLog
					activity={activity}
					className={place.activity}
					href={logHref}
					now={hq.now}
					wide={!(tools || activityBeside(panels))}
				/>
			) : null}
			{tools ? (
				<OfficerTools
					actions={tools.actions}
					className={place.tools}
					contracts={tools.contracts}
					manageHref={manageHref}
					nowMs={nowMs}
					offer={tools.offer}
					onOpenPick={onOpenPick}
				/>
			) : null}
		</div>
	);
}
