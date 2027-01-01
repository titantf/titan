"use client";

import type { ReactionGroup } from "@hype/contracts/forum";
import { whoReacted } from "@hype/contracts/reaction-state";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { Num } from "@/components/core/num";
import { Tip } from "@/components/mvm/options/tip";
import { TAP_AREA } from "@/lib/tap-area";
import { chipsId } from "./flight";
import { ReactionGlyph } from "./reaction-glyph";

/**
 * The reactions on a post, a comment, a thread or a reply, with their counts.
 * Who reacted shows on hover, and on a phone while a finger holds one.
 */
export function Reactions({
	canReact,
	className,
	id,
	reactions,
	onToggle,
}: {
	/** False: signed out, or the thread is locked or archived. */
	canReact: boolean;
	className?: string;
	/** What they are on. */
	id: string;
	reactions: ReactionGroup[];
	onToggle: (reaction: ReactionGroup) => void;
}) {
	if (reactions.length === 0) {
		return null;
	}
	return (
		<fieldset
			className={cn("flex flex-wrap gap-1.5 max-md:gap-y-[16px]", className)}
			id={chipsId(id)}
		>
			<legend className="sr-only">Reactions</legend>
			{reactions.map((r) => (
				<Tip key={r.emote.id} text={whoReacted(r)}>
					<button
						// Not `disabled`: that would hide who reacted in a locked thread.
						aria-disabled={!canReact}
						aria-pressed={r.mine}
						className={cn(
							"inline-flex h-7 select-none items-center gap-1 rounded-full px-2 text-xs tabular-nums transition-colors [-webkit-touch-callout:none]",
							TAP_AREA,
							r.mine ? "bg-foreground text-background" : "bg-tint",
							canReact && !r.mine && "hover:bg-tint-strong",
							!canReact && "cursor-default"
						)}
						data-reaction={r.emote.id}
						onClick={
							canReact
								? (event) => {
										// The last one to take it back removes the emote.
										keepFocusNear(event);
										onToggle(r);
									}
								: undefined
						}
						type="button"
					>
						<ReactionGlyph
							className="text-[15px]"
							emote={r.emote}
							imageClassName="size-4"
						/>
						<Num value={r.count} />
					</button>
				</Tip>
			))}
		</fieldset>
	);
}
