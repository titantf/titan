"use client";

import type {
	ServerTemplateList,
	TemplateServer,
} from "@hype/contracts/staff-server-templates";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardListIcon } from "lucide-react";
import { useState } from "react";

import { Flag } from "@/components/core/flag";
import { RelativeTime } from "@/components/site/relative-time";
import { errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { serverPluginsQuery } from "../plugins/plugin-queries";
import { placeFlag } from "../server-place";
import { fillFromReport } from "./template-draft";
import type { TemplateDraftState } from "./use-template-draft";

/** Pick a server; every file of its last plugin report goes in as on. */
function FillDialog({
	edit,
	servers,
	open,
	onOpenChange,
}: {
	edit: TemplateDraftState;
	/** Servers that sent a plugin report. */
	servers: TemplateServer[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [serverId, setServerId] = useState(servers[0]?.id ?? "");
	const fill = useMutation({
		mutationFn: () =>
			queryClient.fetchQuery({
				...serverPluginsQuery(serverId),
				staleTime: 0,
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not load the plugin report")),
		onSuccess: (report) => {
			const { added, part } = fillFromReport(edit.draft, report.plugins);
			edit.setDraft({ plugins: part.plugins });
			toast.success(
				added > 0
					? `Added ${countLabel(added, "plugin")} from ${report.server.name}`
					: `The template already names every plugin of ${report.server.name}`
			);
			onOpenChange(false);
		},
	});
	const picked = servers.find((s) => s.id === serverId);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Fill from a server's last plugin report</DialogTitle>
					<DialogDescription>
						Every plugin file the server reported goes in as on. Files the
						template names already stay as they are. Nothing is saved until you
						press Save changes.
					</DialogDescription>
				</DialogHeader>
				<OptionSelect
					aria-label="Server"
					onValueChange={setServerId}
					options={servers.map((s) => ({
						icon: <Flag code={placeFlag(s)} />,
						label: s.name,
						value: s.id,
					}))}
					value={serverId}
				/>
				{picked?.reportedAt ? (
					<p className="text-muted-foreground text-sm">
						Reported <RelativeTime date={picked.reportedAt} />
					</p>
				) : null}
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={fill.isPending}
						disabled={!serverId}
						onClick={() => fill.mutate()}
					>
						{fill.isPending ? <Spinner /> : null}
						Fill in
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** "Fill from a server's last plugin report", on the Plugins tab. */
export function TemplateFillButton({
	edit,
	list,
}: {
	edit: TemplateDraftState;
	list: ServerTemplateList;
}) {
	const [filling, setFilling] = useState(false);
	const reported = list.servers.filter((server) => server.reportedAt);
	return (
		<>
			<Button
				disabled={reported.length === 0}
				onClick={() => setFilling(true)}
				size="sm"
				variant="outline"
			>
				<ClipboardListIcon data-icon="inline-start" />
				Fill from a server's last plugin report
			</Button>
			{reported.length > 0 ? (
				<FillDialog
					edit={edit}
					onOpenChange={setFilling}
					open={filling}
					servers={reported}
				/>
			) : null}
		</>
	);
}
