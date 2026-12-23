"use client";

import type {
	ConfigKind,
	ConfigPart,
	ServerConfig,
	ServerConfigList,
} from "@hype/contracts/staff-server-configs";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	FileInputIcon,
	RotateCcwIcon,
	SaveIcon,
	Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { Panel, PanelTitle, StaffPage } from "@/components/admin/kit/surface";
import { ConfirmButton, ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { BackToConfigs } from "./back-to-configs";
import { ConfigDetailsPanel } from "./config-details-panel";
import { addPart, type ConfigDraft, editPart } from "./config-draft";
import {
	CONFIGS_API,
	CONFIGS_HREF,
	configListQuery,
	configQuery,
} from "./config-queries";
import { ConfigVersionsPanel } from "./config-versions-panel";
import { ImportCfgDialog } from "./import-cfg-dialog";
import { PackMapsPanel } from "./pack-maps-panel";
import { PackServersPanel } from "./pack-servers-panel";
import { PluginList, SettingList } from "./part-editor";
import { type ConfigDraftState, useConfigDraft } from "./use-config-draft";

const FIELD_NAMES: Record<keyof ConfigDraft, string> = {
	description: "note",
	maps: "single maps",
	matches: "maps of this pack",
	name: "name",
	plugins: "plugins",
	settings: "settings",
};

const LEVEL_HINTS: Record<ConfigKind, string> = {
	all: "Every server starts from this. A mode pack, a server or a single map can change it.",
	pack: "For the maps of this pack, on the servers that use it. Wins over All servers.",
	server:
		"This server only. Wins over All servers and its packs. A single map of a pack wins over it.",
};

function DeletePack({ pack }: { pack: ServerConfig }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: () => api.delete<{ ok: true }>(`${CONFIGS_API}/${pack.key}`),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not delete the pack")),
		onSuccess: () => {
			toast.success(`Deleted ${pack.name}`);
			queryClient.invalidateQueries({ queryKey: configListQuery.queryKey });
			queryClient.removeQueries({ queryKey: configQuery(pack.key).queryKey });
			router.replace(CONFIGS_HREF);
		},
	});
	return (
		<ConfirmButton
			confirmLabel="Delete pack"
			description="Its plugins, settings and older versions are gone for good."
			destructive
			disabled={pack.serverIds.length > 0 || remove.isPending}
			onConfirm={() => remove.mutate()}
			size="default"
			title={`Delete ${pack.name}?`}
		>
			<Trash2Icon />
			Delete
		</ConfirmButton>
	);
}

/** Above the tab bar on a phone: what is not saved yet, Discard and Save. */
function SaveBar({ edit }: { edit: ConfigDraftState }) {
	const busy = edit.save.isPending;
	const names = edit.changed.map((field) => FIELD_NAMES[field]).join(", ");
	const problem = edit.outdated
		? "Somebody else saved this config. Discard your changes to load the new version, then make them again."
		: edit.problem;
	return (
		<div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 pb-3 md:bottom-0">
			<div className="flex flex-col gap-3 rounded-xl bg-popover/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
				<p
					aria-live="polite"
					className={
						problem
							? "min-w-0 text-sm text-warning"
							: "min-w-0 text-muted-foreground text-sm"
					}
					role="status"
				>
					{problem ?? `Not saved yet: ${names}.`}
				</p>
				<div className="flex shrink-0 gap-2">
					<Button disabled={busy} onClick={edit.discard} variant="outline">
						<RotateCcwIcon />
						Discard
					</Button>
					<Button
						className="flex-1 sm:flex-none"
						disabled={busy || problem !== null}
						onClick={() => edit.save.mutate()}
					>
						{busy ? <Spinner /> : <SaveIcon />}
						Save changes
					</Button>
				</div>
			</div>
		</div>
	);
}

/** The plugins and settings of the config itself. */
function OwnPartPanel({
	edit,
	kind,
	canEdit,
}: {
	edit: ConfigDraftState;
	kind: ConfigKind;
	canEdit: boolean;
}) {
	const [importing, setImporting] = useState(false);
	const onChange = (part: ConfigPart) =>
		edit.edit((d) => editPart(d, null, () => part));
	return (
		<Panel aria-label="Plugins and settings" className="space-y-4">
			<PanelTitle
				actions={
					canEdit ? (
						<Button
							onClick={() => setImporting(true)}
							size="sm"
							variant="outline"
						>
							<FileInputIcon data-icon="inline-start" />
							Read a .cfg file
						</Button>
					) : null
				}
				hint={LEVEL_HINTS[kind]}
				title="Plugins and settings"
			/>
			<PluginList canEdit={canEdit} onChange={onChange} part={edit.draft} />
			<SettingList canEdit={canEdit} onChange={onChange} part={edit.draft} />
			<ImportCfgDialog
				onAdd={(part) =>
					edit.edit((d) => editPart(d, null, (old) => addPart(old, part)))
				}
				onOpenChange={setImporting}
				open={importing}
				target={kind === "pack" ? "this pack" : "this config"}
			/>
		</Panel>
	);
}

/** The editor of one config: all servers, a mode pack or one server. */
export function ConfigEditor({
	config,
	list,
	canEdit,
}: {
	config: ServerConfig;
	list: ServerConfigList;
	canEdit: boolean;
}) {
	const edit = useConfigDraft(config);
	const guard = useUnsavedGuard(edit.dirty);
	const isPack = config.kind === "pack";
	const version =
		config.revision > 0 ? `Version ${config.revision}.` : "Not saved yet.";
	return (
		<StaffPage
			actions={
				<>
					<BackToConfigs />
					{canEdit && isPack ? <DeletePack pack={config} /> : null}
				</>
			}
			className="max-w-6xl"
			description={`${version} Game servers do not read this yet: each keeps its own files until it is switched over.${
				canEdit ? "" : " Only admins can change a config."
			}`}
			title={config.name}
		>
			<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
				<div className="min-w-0 space-y-5">
					<OwnPartPanel canEdit={canEdit} edit={edit} kind={config.kind} />
					{isPack ? (
						<PackMapsPanel
							canEdit={canEdit}
							draft={edit.draft}
							onEdit={edit.edit}
						/>
					) : null}
				</div>
				<div className="min-w-0 space-y-5">
					<ConfigDetailsPanel canEdit={canEdit} edit={edit} isPack={isPack} />
					{isPack ? (
						<PackServersPanel canEdit={canEdit} list={list} pack={config} />
					) : null}
					<ConfigVersionsPanel
						blocked={edit.dirty}
						canEdit={canEdit}
						config={config}
						onRestored={edit.load}
					/>
				</div>
			</div>
			{canEdit && edit.dirty ? <SaveBar edit={edit} /> : null}
			<ConfirmDialog
				confirmLabel="Leave without saving"
				description="Your changes to this config are not saved and are lost."
				destructive
				onConfirm={guard.leave}
				onOpenChange={(open) => (open ? undefined : guard.stay())}
				open={guard.pending !== null}
				title="Leave without saving?"
			/>
		</StaffPage>
	);
}
