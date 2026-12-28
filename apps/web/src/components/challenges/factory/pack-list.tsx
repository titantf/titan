"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";
import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";

import type { EditedPack } from "./edit-pack";
import { packLine } from "./pack-line";
import { OPTIONS_KEY } from "./shared";

/* The editor is a chunk of its own, loaded on first open. */
const EditPack = dynamic(() => import("./edit-pack").then((m) => m.EditPack), {
	ssr: false,
});

interface Toggle {
	enabled: boolean;
	id: string;
	name: string;
}

function PackDetails({ pack }: { pack: FactoryOptions["sets"][number] }) {
	const dateTime = useHydrated() ? formatViewerDateTime : formatUtcDateTime;
	const line = packLine(pack, dateTime);
	return line ? <p className="text-muted-foreground text-xs">{line}</p> : null;
}

export function PackList({ options }: { options: FactoryOptions }) {
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState<EditedPack | null>(null);
	const editorMounted = useOpenedOnce(editing !== null);
	const toggle = useInstantSave<Toggle, unknown>({
		failed: ({ enabled, name }) =>
			`Could not switch ${name} ${enabled ? "on" : "off"}`,
		reason: errorMessage,
		refresh: () => queryClient.invalidateQueries({ queryKey: OPTIONS_KEY }),
		save: ({ enabled, id }) =>
			api.patch(`/api/challenges/factory/sets/${id}`, { enabled }),
		scope: OPTIONS_KEY,
		views: [
			instantView<FactoryOptions, Toggle>({
				queryKey: OPTIONS_KEY,
				show: (all, { enabled, id }) => ({
					...all,
					sets: all.sets.map((set) =>
						set.id === id ? { ...set, enabled } : set
					),
				}),
			}),
		],
	});
	if (options.sets.length === 0) {
		return <p className="text-muted-foreground text-sm">No campaigns yet.</p>;
	}
	return (
		<>
			<ul className="divide-y rounded-lg bg-tint">
				{options.sets.map((s) => (
					<li
						className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
						key={s.id}
					>
						<div className="min-w-0 flex-1 basis-60">
							<p className="wrap-anywhere font-medium text-sm">
								{s.name}{" "}
								<span className="text-muted-foreground text-xs">
									{s.categoryName}
								</span>
							</p>
							<PackDetails pack={s} />
						</div>
						<div className="ms-auto flex flex-wrap items-center gap-3">
							{s.newPlayersOnly ? (
								<Badge variant="outline">New players</Badge>
							) : null}
							{s.code ? (
								<Badge className="font-mono" variant="outline">
									{s.code}
								</Badge>
							) : null}
							<Button
								aria-label={`Edit ${s.name}`}
								onClick={() => setEditing({ id: s.id, name: s.name })}
								size="sm"
								type="button"
								variant="ghost"
							>
								Edit
							</Button>
							{options.isRoot ? (
								<Switch
									aria-label={`Enable ${s.name}`}
									checked={s.enabled}
									onCheckedChange={(enabled) =>
										toggle.mutate({ enabled, id: s.id, name: s.name })
									}
								/>
							) : (
								<Badge variant={s.enabled ? "default" : "secondary"}>
									{s.enabled ? "Live" : "Disabled"}
								</Badge>
							)}
						</div>
					</li>
				))}
			</ul>
			{editorMounted ? (
				<EditPack
					onClose={() => setEditing(null)}
					options={options}
					pack={editing}
				/>
			) : null}
		</>
	);
}
