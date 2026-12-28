"use client";

import {
	HOST_EDIT_MAX_BYTES,
	type HostFileContent,
	type HostFileSaved,
	parentPath,
} from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, SaveIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton, ConfirmDialog } from "@/components/core/confirm-button";
import { ApiError, api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { hostPartHref } from "./host-links";
import { hostApi, hostFileQuery, useRefreshHost } from "./host-queries";
import { boxText, withLineEnds } from "./line-ends";

function editorHint(canSave: boolean, tooBig: boolean): string {
	if (tooBig) {
		return "Too big to save here.";
	}
	return canSave
		? "The server reads most files again on a map change or a restart."
		: "Read only.";
}

function EditorPanel({
	actions,
	children,
	hint,
	id,
	path,
}: {
	actions?: ReactNode;
	children: ReactNode;
	hint?: string;
	id: string;
	path: string;
}) {
	return (
		<Panel aria-label="File" className="space-y-3">
			<PanelTitle
				actions={
					<>
						<Button
							nativeButton={false}
							render={
								<Link href={hostPartHref(id, "files", parentPath(path))} />
							}
							size="sm"
							variant="outline"
						>
							<ArrowLeftIcon data-icon="inline-start" />
							Back to folder
						</Button>
						{actions}
					</>
				}
				hint={hint}
				title={<span className="break-all font-mono text-sm">{path}</span>}
			/>
			{children}
		</Panel>
	);
}

/** Said when a save was refused because someone else saved first. */
function ChangedNote({
	message,
	onLoad,
}: {
	message: string;
	onLoad: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning/15 p-3 text-sm">
			<p className="min-w-0 flex-1 basis-56" role="alert">
				{message}
			</p>
			<ConfirmButton
				confirmLabel="Open the newer file"
				description="Your own changes to this file are lost. Copy them first if you still need them."
				destructive
				onConfirm={onLoad}
				title="Open the newer file?"
			>
				Open the newer file
			</ConfirmButton>
		</div>
	);
}

/**
 * The file as it was opened and the text as it is now. A later read of the file never
 * touches what staff typed: only `onReload` starts over.
 */
function EditorForm({
	canSave,
	file,
	id,
	onReload,
}: {
	canSave: boolean;
	file: HostFileContent;
	id: string;
	onReload: () => void;
}) {
	const { path } = file;
	const refresh = useRefreshHost(id);
	const [base, setBase] = useState(() => ({
		content: file.content,
		text: boxText(file.content),
		version: file.version,
	}));
	const [text, setText] = useState(base.text);
	const content = withLineEnds(text, base.content);
	const tooBig = new TextEncoder().encode(content).length > HOST_EDIT_MAX_BYTES;
	const changed = text !== base.text;
	const guard = useUnsavedGuard(canSave && changed);
	const save = useMutation({
		mutationFn: (sent: { content: string; text: string }) =>
			api.put<HostFileSaved>(hostApi(id, "/files/content"), {
				content: sent.content,
				path,
				version: base.version,
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "The file was not saved")),
		onSuccess: (saved, sent) => {
			toast.success(`Saved ${path}`);
			setBase({ ...sent, version: saved.version });
			refresh("files");
		},
	});
	const newer =
		save.error instanceof ApiError && save.error.code === "FILE_CHANGED"
			? save.error.message
			: null;
	return (
		<EditorPanel
			actions={
				canSave ? (
					<Button
						busy={save.isPending}
						disabled={!changed || tooBig}
						onClick={() => save.mutate({ content, text })}
						size="sm"
					>
						{save.isPending ? (
							<Spinner />
						) : (
							<SaveIcon data-icon="inline-start" />
						)}
						Save
					</Button>
				) : null
			}
			hint={editorHint(canSave, tooBig)}
			id={id}
			path={path}
		>
			{newer ? <ChangedNote message={newer} onLoad={onReload} /> : null}
			<Textarea
				aria-label={path}
				className="min-h-80 font-mono text-xs leading-relaxed md:min-h-[28rem]"
				onChange={(e) => setText(e.target.value)}
				readOnly={!canSave}
				spellCheck={false}
				value={text}
				wrap="off"
			/>
			<ConfirmDialog
				confirmLabel="Leave without saving"
				description="Your changes to this file are not saved and are lost."
				destructive
				onConfirm={guard.leave}
				onOpenChange={(open) => (open ? undefined : guard.stay())}
				open={guard.pending !== null}
				title="Leave without saving?"
			/>
		</EditorPanel>
	);
}

/** One text file of the server: read it, and save it when changes are on. */
export function FileEditor({
	canSave,
	id,
	path,
}: {
	canSave: boolean;
	id: string;
	path: string;
}) {
	const file = useQuery(hostFileQuery(id, path));
	const [round, setRound] = useState(0);
	const reload = async () => {
		const { data, error } = await file.refetch();
		if (error || !data) {
			toast.error(errorMessage(error, "Could not open this file"));
			return;
		}
		setRound((n) => n + 1);
	};
	if (file.data) {
		return (
			<EditorForm
				canSave={canSave}
				file={file.data}
				id={id}
				key={round}
				onReload={reload}
			/>
		);
	}
	return (
		<EditorPanel id={id} path={path}>
			{file.error ? (
				<LoadError
					error={file.error}
					onRetry={() => file.refetch()}
					title="Could not open this file"
				/>
			) : (
				<SkeletonRows className="h-80 rounded-lg" count={1} />
			)}
		</EditorPanel>
	);
}
