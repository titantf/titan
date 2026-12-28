"use client";

import type {
	ServerTemplate,
	ServerTemplateList,
	TemplateServer,
} from "@hype/contracts/staff-server-templates";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Spinner } from "@hype/ui/components/spinner";
import { useId, useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";

import { LeaveGuard } from "../leave-guard";
import { ServerPlaceName } from "../server-place-name";
import { assignText, serverPill } from "./template-draft";
import { useAssignServers } from "./use-assign-servers";

function ServerRow({
	server,
	template,
	other,
	checked,
	canEdit,
	onCheck,
}: {
	server: TemplateServer;
	template: ServerTemplate;
	/** The name of the other template it is on now. */
	other: string | undefined;
	checked: boolean;
	canEdit: boolean;
	onCheck: (on: boolean) => void;
}) {
	const id = useId();
	const pill = serverPill(server, template);
	let note = "On no template: keeps its own map rotation";
	if (other) {
		note = checked
			? `Moves off ${other} when you save`
			: `On ${other}: ticking it moves it off`;
	}
	return (
		<li className="flex items-start gap-3 py-2.5">
			<Checkbox
				checked={checked}
				className="mt-0.5"
				disabled={!canEdit}
				id={id}
				onCheckedChange={onCheck}
			/>
			<div className="min-w-0 flex-1 space-y-1">
				<label className="block text-sm" htmlFor={id}>
					<ServerPlaceName
						note={server.enabled ? null : "switched off"}
						place={server}
					/>
				</label>
				{server.templateId === template.id ? (
					<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
						<StatusPill tone={pill.tone}>{pill.label}</StatusPill>
						{server.reportedAt ? (
							<span>
								Reported <RelativeTime date={server.reportedAt} />
							</span>
						) : null}
					</p>
				) : (
					<p className="text-muted-foreground text-xs">{note}</p>
				)}
			</div>
		</li>
	);
}

/** Which servers load this template. Saved on its own, apart from the rest. */
export function TemplateServersPanel({
	canEdit,
	list,
	template,
}: {
	canEdit: boolean;
	list: ServerTemplateList;
	template: ServerTemplate;
}) {
	/** What was ticked or cleared here and is not saved yet. */
	const [ticked, setTicked] = useState<Record<string, boolean>>({});
	const names = new Map(list.items.map((item) => [item.id, item.name]));
	const { servers } = list;
	const mine = (server: TemplateServer) => server.templateId === template.id;
	const isOn = (server: TemplateServer) => ticked[server.id] ?? mine(server);
	const turnedOn = servers.filter((s) => isOn(s) && !mine(s));
	const moved = turnedOn.filter((s) => s.templateId !== null);
	const turnedOff = servers.filter((s) => !isOn(s) && mine(s));
	const changed = turnedOn.length + turnedOff.length > 0;
	const assign = useAssignServers({
		assignment: () => ({
			serverIds: servers.filter(isOn).map((server) => server.id),
			templateId: template.id,
			was: servers.filter(mine).map((server) => server.id),
		}),
		onSaved: () => setTicked({}),
		saved: "Servers saved",
	});
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				hint="A server is on one template at most: ticking a server that is on another template moves it off that one."
				title="Servers"
			/>
			{servers.length > 0 ? (
				<ul className="mt-2">
					{servers.map((server) => (
						<ServerRow
							canEdit={canEdit && !assign.isPending}
							checked={isOn(server)}
							key={server.id}
							onCheck={(on) =>
								setTicked((old) => ({ ...old, [server.id]: on }))
							}
							other={
								server.templateId && !mine(server)
									? names.get(server.templateId)
									: undefined
							}
							server={server}
							template={template}
						/>
					))}
				</ul>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					No game servers are registered.
				</p>
			)}
			{canEdit && servers.length > 0 ? (
				<ConfirmButton
					busy={assign.isPending}
					className="mt-3"
					confirmLabel="Save servers"
					description={assignText(
						turnedOn.length,
						moved.length,
						turnedOff.length
					)}
					disabled={!changed}
					onConfirm={() => assign.mutate()}
					size="default"
					title={`Change the servers of ${template.name}?`}
					variant="secondary"
				>
					{assign.isPending ? <Spinner /> : null}
					Save servers
				</ConfirmButton>
			) : null}
			<LeaveGuard
				description="Your choice of servers is not saved and is lost."
				dirty={canEdit && changed}
			/>
		</Panel>
	);
}
