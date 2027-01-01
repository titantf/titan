"use client";

import type { ReactionGroup } from "@hype/contracts/forum";
import type { OwnReaction } from "@hype/contracts/reaction-state";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { SmilePlusIcon } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useMe } from "@/hooks/use-me";
import { ROW_BUTTON, ROW_ICON } from "../action-row";
import type { LiveCounts } from "../known-counts";
import type { LikeControl } from "../like-button";
import { useOwnReactions } from "./own-reactions";
import { Reactions } from "./reaction-chips";
import { type HoldProps, usePressHold } from "./use-press-hold";
import { useReactionTray } from "./use-reaction-tray";

/** The reactions of what an action row is about (#1235, #6345). */
export interface RowReactions {
	/** A post or a comment: they are saved under it. */
	address?: string;
	/** Its author allows them, as loaded. */
	allow: boolean;
	/** As loaded. */
	groups: ReactionGroup[] | undefined;
	/** The button's name to a screen reader. */
	label: string;
	/** A forum reply: its thread saves them. Without it they are read-only. */
	onReact?: (reaction: OwnReaction) => void;
}

const NONE: ReactionGroup[] = [];
const OFF: RowReactions = { allow: false, groups: NONE, label: "" };

/** What a row draws for its reactions; all of it empty where they are off. */
export function useRowReactions({
	counts,
	heart,
	id,
	of = OFF,
	saidAt,
}: {
	counts: LiveCounts | null;
	heart: RefObject<LikeControl | null>;
	/** The post, comment or reply. */
	id: string;
	of?: RowReactions;
	saidAt: number;
}): { button: ReactNode; chips: ReactNode; hold: HoldProps; tray: ReactNode } {
	const { address, allow, groups = NONE, label, onReact } = of;
	const me = useMe();
	const signedIn = Boolean(me.data);
	const own = useOwnReactions({ address, counts, groups, id, saidAt });
	// The author can turn them off while the row is on screen.
	const on = address && counts ? counts.reactions !== undefined : allow;
	const save = address ? own.react : onReact;
	const react = on && signedIn ? save : undefined;
	const shown = address ? own.shown : groups;
	const { button, onHold, tray } = useReactionTray({
		groups: shown,
		heart,
		id,
		onReact: (reaction) => react?.(reaction),
	});
	const hold = usePressHold(
		on && (signedIn || me.isPending),
		react ? onHold : undefined
	);
	return {
		button: react ? (
			<Button
				aria-label={label}
				className={cn(ROW_BUTTON, "px-[7px]")}
				data-tap=""
				title="React"
				variant="ghost"
				{...button}
			>
				<SmilePlusIcon className={ROW_ICON} strokeWidth={2} />
				<span data-quiet-word="">react</span>
			</Button>
		) : null,
		chips: on ? (
			<Reactions
				canReact={react !== undefined}
				className="pt-2 pb-1 max-md:pt-3"
				id={id}
				onToggle={({ emote, mine }) => react?.({ emote, reacted: !mine })}
				reactions={shown}
			/>
		) : null,
		hold,
		tray: react ? tray : null,
	};
}
