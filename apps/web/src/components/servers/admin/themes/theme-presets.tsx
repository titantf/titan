"use client";

import {
	type ServerThemePreset,
	THEME_PRESETS_MAX,
} from "@hype/contracts/staff-server-theme-looks";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { lookText } from "./preset-model";
import { ThemePicture } from "./theme-picture";
import {
	copyPresetHref,
	NEW_PRESET_HREF,
	presetHref,
	themePresetsQuery,
	useDeletePreset,
	useThemeEverywhere,
} from "./theme-queries";

function PresetActions({ preset }: { preset: ServerThemePreset }) {
	const { name, title } = preset;
	const everywhere = useThemeEverywhere();
	const remove = useDeletePreset();
	return (
		<div className="flex flex-wrap gap-2">
			<ConfirmButton
				busy={everywhere.isPending}
				className="pointer-coarse:h-11 max-sm:h-11"
				confirmLabel="Use everywhere"
				description="Every map of every game server gets it from now on. A map with its own saved theme keeps that one."
				label={`Use ${title} on every server`}
				onConfirm={() => everywhere.mutate(name)}
				title={`Use ${title} on every server?`}
			>
				Every server
			</ConfirmButton>
			<Button
				aria-label={`Edit ${title}`}
				className="pointer-coarse:h-11 max-sm:h-11"
				nativeButton={false}
				render={<Link href={presetHref(name)} />}
				size="sm"
				variant="outline"
			>
				Edit
			</Button>
			<Button
				aria-label={`Copy ${title}`}
				className="pointer-coarse:h-11 max-sm:h-11"
				nativeButton={false}
				render={<Link href={copyPresetHref(name)} />}
				size="sm"
				variant="outline"
			>
				Copy
			</Button>
			<ConfirmButton
				busy={remove.isPending}
				className="pointer-coarse:h-11 max-sm:h-11"
				confirmLabel="Delete"
				description="It goes away on every server. Maps that have it saved get their usual look back."
				destructive
				label={`Delete ${title}`}
				onConfirm={() => remove.mutate(name)}
				title={`Delete ${title}?`}
			>
				Delete
			</ConfirmButton>
		</div>
	);
}

function PresetList({ canAdmin }: { canAdmin: boolean }) {
	const query = useQuery(themePresetsQuery);
	if (!query.data) {
		return query.error ? (
			<LoadError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the presets"
			/>
		) : (
			<SkeletonRows className="h-20 rounded-xl" count={2} />
		);
	}
	const { items } = query.data;
	if (items.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				No presets yet. Mix your own sky, light, colours, fog and weather, and
				every server can use it.
			</p>
		);
	}
	return (
		<ul className="space-y-2">
			{items.map((preset) => (
				<li
					className="flex flex-col gap-3 rounded-xl bg-tint p-3 sm:flex-row sm:items-center"
					key={preset.name}
				>
					<ThemePicture className="w-full sm:w-28" name={preset.name} />
					<div className="min-w-0 flex-1 text-sm">
						<p className="break-words font-medium">{preset.title}</p>
						<p className="text-muted-foreground">{lookText(preset.look)}</p>
					</div>
					{canAdmin ? <PresetActions preset={preset} /> : null}
				</li>
			))}
		</ul>
	);
}

/** The themes staff mixed themselves; every game server has them. */
export function ThemePresets({ canAdmin }: { canAdmin: boolean }) {
	return (
		<Panel aria-label="Presets" className="space-y-4">
			<PanelTitle
				actions={
					canAdmin ? (
						<Button
							nativeButton={false}
							render={<Link href={NEW_PRESET_HREF} />}
							size="sm"
						>
							<PlusIcon data-icon="inline-start" />
							New preset
						</Button>
					) : null
				}
				hint={`Our own mixes, on every server and in the game under !themes. Up to ${THEME_PRESETS_MAX}.`}
				title="Presets"
			/>
			<PresetList canAdmin={canAdmin} />
		</Panel>
	);
}
