"use client";

import { cn } from "@hype/ui/lib/utils";
import { SmartphoneIcon, TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { LevelNum } from "@/components/core/num";
import { UserAvatar } from "@/components/core/user-chip";
import { PlayerName } from "@/components/flair/player-name";
import {
	gameChatFit,
	leftOutNotes,
	NAME_ROOM,
	scoreboardName,
} from "@/components/name-tags/name-fit";
import type {
	ChatPrefix,
	NameDyes,
	NameSelf,
	NameTags,
} from "@/components/name-tags/types";
import { TAP_TALL } from "@/lib/tap-area";
import { KillFeedLine, type Team, Tf2Chat } from "./tf2-chat";

const TEAMS: { dot: string; id: Team; label: string }[] = [
	{ dot: "bg-[#b8383b]", id: "red", label: "RED" },
	{ dot: "bg-[#5885a2]", id: "blu", label: "BLU" },
];

function PreviewLabel({ children }: { children: ReactNode }) {
	return (
		<h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
			{children}
		</h4>
	);
}

function SiteRow({ children, place }: { children: ReactNode; place: string }) {
	return (
		<div className="flex items-center gap-2.5 rounded-lg bg-tint px-3 py-2.5">
			{children}
			<span className="ml-auto shrink-0 pl-2 text-[10px] text-muted-foreground uppercase tracking-wide">
				{place}
			</span>
		</div>
	);
}

/**
 * The player's name as others see it, in the three places it appears: game
 * chat (TF2's own look), the kill feed, and the site (profile header, post
 * author, chat). `compact` is the short form inside the picker; on a phone it
 * shows game chat only, so the search and the tags fit under it.
 */
export function NamePreview({
	compact = false,
	dyes,
	prefix,
	self,
	tags,
}: {
	compact?: boolean;
	dyes?: NameDyes;
	prefix?: ChatPrefix | null;
	self: NameSelf;
	/** What the slots hold, before any place leaves a tag out. */
	tags: NameTags;
}) {
	const [team, setTeam] = useState<Team>("red");
	const game = gameChatFit(tags, self.name);
	const notes = leftOutNotes(tags, self.name);
	const name = { nameColor: self.nameColor, steamId: self.steamId, tags };
	return (
		<div className="space-y-3">
			<div
				className={cn(
					"grid gap-3",
					!compact && "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
				)}
			>
				<div className="min-w-0 space-y-1.5">
					<div className="flex items-center justify-between gap-2">
						<PreviewLabel>In game chat</PreviewLabel>
						{/* biome-ignore lint/a11y/useSemanticElements: two toggle buttons, not a form field */}
						<div
							aria-label="Team shown in the preview"
							className="flex gap-1"
							role="group"
						>
							{TEAMS.map((option) => (
								<button
									aria-pressed={team === option.id}
									className={cn(
										"inline-flex h-6 items-center gap-1.5 rounded-md px-2 font-medium text-muted-foreground text-xs hover:bg-muted aria-pressed:bg-muted aria-pressed:text-foreground",
										TAP_TALL
									)}
									key={option.id}
									onClick={() => setTeam(option.id)}
									type="button"
								>
									<span
										aria-hidden
										className={cn("size-2 rounded-full", option.dot)}
									/>
									{option.label}
								</button>
							))}
						</div>
					</div>
					<Tf2Chat
						lines={compact ? 2 : undefined}
						look={{ dyes, name: self.name, prefix, tags: game.tags, team }}
						phoneLines={compact ? 1 : undefined}
					>
						{compact ? null : (
							<div className="mt-3">
								<KillFeedLine
									name={scoreboardName(tags, self.name)}
									team={team}
									victim="Sam"
								/>
							</div>
						)}
					</Tf2Chat>
					<p className="text-muted-foreground text-xs tabular-nums">
						Tags and name use {game.fit.used} of {NAME_ROOM.gameChat} characters
						of the chat line.
						{compact
							? null
							: ` The kill feed and scoreboard have room for ${NAME_ROOM.scoreboard}, without colours.`}
					</p>
				</div>
				<div className={cn("min-w-0 space-y-1.5", compact && "max-md:hidden")}>
					<div className="flex h-6 items-center">
						<PreviewLabel>On the site</PreviewLabel>
					</div>
					<div className="space-y-1">
						<SiteRow place="Profile">
							<UserAvatar className="size-10" user={self} />
							<div className="min-w-0">
								<p className="font-semibold text-lg leading-tight tracking-tight">
									<PlayerName context="profile" {...name}>
										{self.name}
									</PlayerName>
								</p>
								{self.level ? (
									<p className="text-muted-foreground text-xs">
										Level <LevelNum value={self.level} />
									</p>
								) : null}
							</div>
						</SiteRow>
						{compact ? null : (
							<>
								<SiteRow place="Post">
									<UserAvatar user={self} />
									<PlayerName
										className="truncate font-medium text-sm"
										{...name}
									>
										{self.name}
									</PlayerName>
								</SiteRow>
								<SiteRow place="Chat">
									<UserAvatar className="size-6 self-start" user={self} />
									<div className="min-w-0 space-y-1">
										<PlayerName
											className="block truncate font-medium text-xs"
											{...name}
										>
											{self.name}
										</PlayerName>
										<p className="w-fit rounded-lg bg-muted px-3 py-1.5 text-sm">
											gg
										</p>
									</div>
								</SiteRow>
							</>
						)}
					</div>
				</div>
			</div>
			{notes.length > 0 ? (
				<ul
					className={cn(
						"space-y-1.5 rounded-lg px-3 py-2 text-xs",
						notes.some((note) => !note.phoneOnly) ? "bg-warning/10" : "bg-tint"
					)}
				>
					{notes.map((note) => {
						const Icon = note.phoneOnly ? SmartphoneIcon : TriangleAlertIcon;
						return (
							<li className="flex gap-2" key={note.text}>
								<Icon
									aria-hidden
									className={cn(
										"mt-0.5 size-3.5 shrink-0",
										note.phoneOnly ? "text-muted-foreground" : "text-warning"
									)}
								/>
								{note.text}
							</li>
						);
					})}
				</ul>
			) : null}
		</div>
	);
}
