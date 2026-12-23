"use client";

import type {
	ServerTemplate,
	ServerTemplateList,
} from "@hype/contracts/staff-server-templates";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RotateCcwIcon, SaveIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { StaffPage } from "@/components/admin/kit/surface";
import { ConfirmButton, ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { BackToTemplates } from "./back-to-templates";
import { TemplateDetailsPanel } from "./template-details-panel";
import type { TemplateDraft } from "./template-draft";
import { TemplatePluginsPanel } from "./template-plugins-panel";
import {
	TEMPLATES_API,
	TEMPLATES_HREF,
	templateListQuery,
	templateQuery,
} from "./template-queries";
import { TemplateServersPanel } from "./template-servers-panel";
import { TemplateVersionsPanel } from "./template-versions-panel";
import {
	type TemplateDraftState,
	useTemplateDraft,
} from "./use-template-draft";

const FIELD_NAMES: Record<keyof TemplateDraft, string> = {
	description: "note",
	name: "name",
	packIds: "mode packs",
	plugins: "plugins",
	poolId: "map pool",
	settings: "settings",
};

function DeleteTemplate({
	template,
	inUse,
}: {
	template: ServerTemplate;
	inUse: boolean;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: () =>
			api.delete<{ ok: true }>(`${TEMPLATES_API}/${template.id}`),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not delete the template")),
		onSuccess: () => {
			toast.success(`Deleted ${template.name}`);
			queryClient.invalidateQueries({ queryKey: templateListQuery.queryKey });
			queryClient.removeQueries({
				queryKey: templateQuery(template.id).queryKey,
			});
			router.replace(TEMPLATES_HREF);
		},
	});
	return (
		<ConfirmButton
			confirmLabel="Delete template"
			description="Its content and its older versions are gone for good."
			destructive
			disabled={inUse || remove.isPending}
			onConfirm={() => remove.mutate()}
			size="default"
			title={`Delete ${template.name}?`}
		>
			<Trash2Icon />
			Delete
		</ConfirmButton>
	);
}

/** Above the tab bar on a phone: what is not saved yet, Discard and Save. */
function SaveBar({ edit }: { edit: TemplateDraftState }) {
	const busy = edit.save.isPending;
	const names = edit.changed.map((field) => FIELD_NAMES[field]).join(", ");
	const problem = edit.outdated
		? "Somebody else saved this template. Discard your changes to load the new version, then make them again."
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

/** The editor of one template: its content, servers and versions. */
export function TemplateEditor({
	template,
	list,
	canEdit,
}: {
	template: ServerTemplate;
	list: ServerTemplateList;
	canEdit: boolean;
}) {
	const edit = useTemplateDraft(template);
	const guard = useUnsavedGuard(edit.dirty);
	const servers = list.servers.filter((s) => s.templateId === template.id);
	return (
		<StaffPage
			actions={
				<>
					<BackToTemplates />
					{canEdit ? (
						<DeleteTemplate inUse={servers.length > 0} template={template} />
					) : null}
				</>
			}
			className="max-w-6xl"
			description={`Revision ${template.revision}, on ${countLabel(servers.length, "server")}. ${
				canEdit
					? "Servers get your changes at their next map change after you save."
					: "Only admins can change a template."
			}`}
			title={template.name}
		>
			<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
				<div className="min-w-0 space-y-5">
					<TemplateDetailsPanel canEdit={canEdit} edit={edit} list={list} />
					<TemplatePluginsPanel canEdit={canEdit} edit={edit} list={list} />
				</div>
				<div className="min-w-0 space-y-5">
					<TemplateServersPanel
						canEdit={canEdit}
						list={list}
						template={template}
					/>
					<TemplateVersionsPanel
						blocked={edit.dirty}
						canEdit={canEdit}
						onRestored={edit.load}
						template={template}
					/>
				</div>
			</div>
			{canEdit && edit.dirty ? <SaveBar edit={edit} /> : null}
			<ConfirmDialog
				confirmLabel="Leave without saving"
				description="Your changes to this template are not saved and are lost."
				destructive
				onConfirm={guard.leave}
				onOpenChange={(open) => (open ? undefined : guard.stay())}
				open={guard.pending !== null}
				title="Leave without saving?"
			/>
		</StaffPage>
	);
}
