"use client";

import type { ServerTemplateList } from "@hype/contracts/staff-server-templates";
import { Button } from "@hype/ui/components/button";
import { ChevronRightIcon, FileInputIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { countLabel } from "@/lib/format";

import { CreatePackDialog } from "../configs/create-pack-dialog";
import { modeHref } from "../server-links";
import { ImportMultiModDialog } from "./import-multi-mod-dialog";

/** The game modes: each has its maps, plugins and settings, for any template. */
export function GameModesPanel({
	canEdit,
	data,
}: {
	canEdit: boolean;
	data: ServerTemplateList;
}) {
	const [creating, setCreating] = useState(false);
	const [importing, setImporting] = useState(false);
	return (
		<Panel aria-label="Game modes">
			<PanelTitle
				actions={
					canEdit ? (
						<div className="flex flex-wrap gap-2">
							<Button
								className="pointer-coarse:h-11 max-sm:h-11"
								onClick={() => setImporting(true)}
								variant="outline"
							>
								<FileInputIcon data-icon="inline-start" />
								Import Multi-Mod
							</Button>
							<Button
								className="pointer-coarse:h-11 max-sm:h-11"
								onClick={() => setCreating(true)}
								variant="outline"
							>
								<PlusIcon data-icon="inline-start" />
								New game mode
							</Button>
						</div>
					) : null
				}
				hint="Plugins and settings for the maps of one game mode. A template picks the ones its servers play."
				title="Game modes"
			/>
			{data.packs.length > 0 ? (
				<ul className="mt-2">
					{data.packs.map((mode) => {
						const used = data.items.filter((t) =>
							t.packIds.includes(mode.id)
						).length;
						return (
							<li key={mode.id}>
								<Link
									className="flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
									href={modeHref(mode.id)}
								>
									<div className="min-w-0 flex-1">
										<p className="break-words font-medium text-sm">
											{mode.name}
										</p>
										{mode.matches.length > 0 ? (
											<p className="break-all font-mono text-muted-foreground text-xs">
												{mode.matches.join(", ")}
											</p>
										) : null}
									</div>
									<StatusPill tone={used > 0 ? "good" : "neutral"}>
										{used > 0
											? `In ${countLabel(used, "template")}`
											: "Not in use"}
									</StatusPill>
									<ChevronRightIcon
										aria-hidden
										className="size-4 shrink-0 text-muted-foreground"
									/>
								</Link>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					{canEdit ? "No game modes yet." : "An admin makes the game modes."}
				</p>
			)}
			{canEdit ? (
				<>
					<CreatePackDialog onOpenChange={setCreating} open={creating} />
					<ImportMultiModDialog onOpenChange={setImporting} open={importing} />
				</>
			) : null}
		</Panel>
	);
}
