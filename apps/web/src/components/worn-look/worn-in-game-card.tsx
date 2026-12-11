"use client";

import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { ReactNode } from "react";
import { useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import type { TfClass } from "@/lib/class-avatar";
import type { WornModels } from "./look";
import { CLASS_NAME, WornStageScene } from "./worn-look-stage";

/** One class a player was seen as, already resolved to models. */
export interface WornCardLook {
	/** Names of the cosmetics, for the list under the figure. */
	items: string[];
	models: WornModels;
	seenAt: string;
	/** The pre-rendered picture of this look, when the render worker made one. */
	still?: string;
	tfClass: TfClass;
}

/**
 * The profile's "Worn in game" card: the player's last look on our servers
 * as a live 3D figure, with a switch between the classes they have a look
 * for. `looks` come from the worn look endpoint, resolved through the
 * manifest (look.ts); `first` is the class they played last. No looks: the
 * card does not render. `own` (the player's own profile) adds a line on when
 * the saved look updates.
 */
export function WornInGameCard({
	looks,
	first,
	own = false,
}: {
	looks: WornCardLook[];
	first?: TfClass | null;
	own?: boolean;
}) {
	const [picked, setPicked] = useState<TfClass | null>(first ?? null);
	const look = looks.find((l) => l.tfClass === picked) ?? looks[0];
	if (!look) {
		return null;
	}
	const still: ReactNode = look.still ? (
		// biome-ignore lint/performance/noImgElement: a worn render at a fixed size from the asset store.
		<img alt="" height={256} src={look.still} width={256} />
	) : undefined;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Worn in game</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="worn-card-stage">
					<WornStageScene
						fallback={still}
						fill
						label={`${CLASS_NAME[look.tfClass]} as worn in game, 3D model`}
						models={look.models}
						turn="sway"
					/>
				</div>
				{looks.length > 1 ? (
					<fieldset className="worn-stage-row">
						<legend className="sr-only">Class</legend>
						{looks.map((l) => (
							<button
								aria-pressed={l.tfClass === look.tfClass}
								className="worn-chip"
								key={l.tfClass}
								onClick={() => setPicked(l.tfClass)}
								type="button"
							>
								{CLASS_NAME[l.tfClass]}
							</button>
						))}
					</fieldset>
				) : null}
				<div className="space-y-1">
					<p className="text-sm font-medium">
						{CLASS_NAME[look.tfClass]}
						<RelativeTime
							className="text-muted-foreground ml-1.5 text-xs font-normal"
							date={look.seenAt}
							prefix="seen"
							withTitle
						/>
					</p>
					{look.items.length > 0 ? (
						<ul className="text-muted-foreground text-xs">
							{look.items.map((name) => (
								<li className="truncate" key={name}>
									{name}
								</li>
							))}
						</ul>
					) : (
						<p className="text-muted-foreground text-xs">No cosmetics</p>
					)}
				</div>
				{own ? (
					<p className="text-muted-foreground border-t pt-2.5 text-xs">
						Saved from your last game. It updates the next time you spawn on a
						titan server.
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}
