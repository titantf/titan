"use client";

import { hasRole } from "@hype/auth/role-rank";
import {
	PING_URL_HINT,
	PLAYER_ALERT_HINT,
	pingTarget,
	playerAlertNumber,
} from "@hype/contracts/servers-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Switch } from "@hype/ui/components/switch";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { ListState } from "../list-state";
import { PlayerAlertField } from "./player-alert-field";
import { REGISTRY_API, tokenGotLost, usePluginToken } from "./plugin-token";
import { REGIONS } from "./regions";
import {
	bodyOf,
	EMPTY_SERVER,
	editOf,
	formOf,
	type ServerForm,
} from "./registry-form";
import {
	REGISTRY_FILTERS,
	REGISTRY_SORTS,
	type RegistryServer,
	registryText,
} from "./registry-list";
import { RegistryRow } from "./registry-row";

const KEY = ["servers", "admin", "registry"] as const;

/** The server the form started from, or a new one. */
type Editing = RegistryServer | "new";

/** Saves the form; the token of a new server, and null when nothing changed. */
async function sendForm(
	editing: Editing,
	form: ServerForm
): Promise<{ token?: string } | null> {
	if (editing === "new") {
		return await api.post<{ token: string }>(REGISTRY_API, bodyOf(form));
	}
	const edit = editOf(editing, form);
	return edit
		? await api.patch<{ token?: string }>(`${REGISTRY_API}/${editing.id}`, edit)
		: null;
}

/** Game server registry (legacy heartbeat_nodes; legacy edited it in MySQL). */
export function RegistryPanel({ role }: { role: string }) {
	const queryClient = useQueryClient();
	const registry = useQuery({
		queryFn: () => api.get<{ items: RegistryServer[] }>(REGISTRY_API),
		queryKey: KEY,
	});
	const { shown, tools } = useListTools({
		filters: REGISTRY_FILTERS,
		rows: registry.data?.items,
		sorts: REGISTRY_SORTS,
		textOf: registryText,
	});
	const [editing, setEditing] = useState<Editing | null>(null);
	const [form, setForm] = useState<ServerForm>(EMPTY_SERVER);
	const formErrors = useFormErrors();
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: KEY });
	};
	const pluginToken = usePluginToken(refresh);
	const onError = (e: Error) => toast.error(errorMessage(e, "Request failed"));

	const save = useMutation({
		mutationFn: (of: Editing) => sendForm(of, form),
		onError: (error, of) => {
			if (of === "new" && tokenGotLost(error)) {
				toast.error(
					"The server was added, but its plugin token did not reach this page. Make a new one with the key button of its row."
				);
				setEditing(null);
				refresh();
				return;
			}
			onError(error);
			if (error instanceof ApiError && error.code === "SERVER_CHANGED") {
				// The form stays open to copy from; the list shows the newer row.
				refresh();
			}
		},
		onSuccess: (res) => {
			setEditing(null);
			if (!res) {
				return;
			}
			toast.success("Saved");
			if (res.token) {
				pluginToken.show(res.token);
			}
			refresh();
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`${REGISTRY_API}/${id}`),
		onError,
		onSuccess: refresh,
	});

	const text = (key: keyof ServerForm, label: string, placeholder = "") => (
		<Field>
			<FieldLabel htmlFor={`reg-${key}`}>{label}</FieldLabel>
			<Input
				id={`reg-${key}`}
				onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
				placeholder={placeholder}
				value={String(form[key])}
			/>
		</Field>
	);
	const toggle = (key: "enabled" | "featured" | "locked", label: string) => (
		<Field orientation="horizontal">
			<Switch
				checked={form[key]}
				id={`reg-${key}`}
				onCheckedChange={(v) => setForm((f) => ({ ...f, [key]: v }))}
			/>
			<FieldLabel htmlFor={`reg-${key}`}>{label}</FieldLabel>
		</Field>
	);

	return (
		<div className="space-y-3">
			<div className="flex justify-end">
				<Button
					onClick={() => {
						setForm(EMPTY_SERVER);
						setEditing("new");
					}}
					size="sm"
				>
					<PlusIcon /> Add server
				</Button>
			</div>
			<ListState
				emptyTitle="No game servers registered"
				errorTitle="Couldn't load the registry"
				isEmpty={!registry.data?.items.length}
				query={registry}
			>
				<ListTools
					label="Search servers"
					placeholder="Name, number or address"
					tools={tools}
				/>
				{shown.length === 0 ? (
					<NoListMatch noun="servers" tools={tools} />
				) : null}
				{/* No columns below lg: each server's parts wrap, so nothing hides at the side. */}
				<div className="rounded-lg bg-tint">
					<Table aria-label="Game servers">
						<TableHeader className="max-lg:hidden">
							<TableRow>
								<TableHead className="pl-4">#</TableHead>
								<TableHead>Server</TableHead>
								<TableHead>Region</TableHead>
								<TableHead>Tags</TableHead>
								<TableHead>Sponsor</TableHead>
								<TableHead>Heartbeat</TableHead>
								<TableHead className="pr-4">
									<span className="sr-only">Actions</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{shown.map((s) => (
								<RegistryRow
									key={s.id}
									onDelete={() => remove.mutate(s.id)}
									onEdit={() => {
										setForm(formOf(s));
										setEditing(s);
									}}
									onToken={(revoke) => pluginToken.make({ revoke, server: s })}
									removing={remove.isPending}
									root={hasRole(role, "root")}
									rotating={pluginToken.busy}
									server={s}
								/>
							))}
						</TableBody>
					</Table>
				</div>
			</ListState>
			<Dialog
				onOpenChange={(open) => (open ? null : setEditing(null))}
				open={editing !== null}
			>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>
							{editing === "new" ? "Add server" : "Edit server"}
						</DialogTitle>
					</DialogHeader>
					<form
						noValidate
						onSubmit={formErrors.onSubmit(
							() => {
								if (editing) {
									save.mutate(editing);
								}
							},
							() => ({
								"reg-pingUrl":
									form.pingUrl.trim() && !pingTarget(form.pingUrl)
										? PING_URL_HINT
										: null,
								"reg-playerAlertAbove":
									form.playerAlertAbove.trim() !== "" &&
									playerAlertNumber(form.playerAlertAbove) === null &&
									PLAYER_ALERT_HINT,
							})
						)}
					>
						<FieldGroup>
							<div className="grid grid-cols-2 gap-3">
								{text("address", "Address", "sg.hub.titan.tf:27015")}
								{text("alias", "Connect alias")}
								<Field>
									<FieldLabel>Region</FieldLabel>
									<Select
										onValueChange={(v) =>
											setForm((f) => ({ ...f, region: String(v) }))
										}
										value={form.region}
									>
										<SelectTrigger aria-label="Region" className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{REGIONS.map((r) => (
												<SelectItem key={r} value={r}>
													{r}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</Field>
								{text("countryId", "Country id", "SG")}
								{text("flagId", "Flag code", "sg")}
								{text("host", "Host", "OVH")}
								{text("nodeId", "Node id")}
								{text("tags", "Tags", "new, mvm, afk")}
							</div>
							<Field>
								<FieldLabel htmlFor="reg-pingUrl">Ping address</FieldLabel>
								<Input
									id="reg-pingUrl"
									inputMode="url"
									onChange={(e) => {
										formErrors.clear("reg-pingUrl");
										setForm((f) => ({ ...f, pingUrl: e.target.value }));
									}}
									placeholder="https://ping-sg1.titan.tf/"
									value={form.pingUrl}
									{...formErrors.invalid("reg-pingUrl")}
								/>
								{formErrors.error("reg-pingUrl")}
								<FieldDescription>
									An https titan.tf address on this server's machine. Players'
									browsers time it to show their own ping. Leave empty to show
									no ping.
								</FieldDescription>
							</Field>
							<PlayerAlertField
								errors={formErrors}
								onChange={(playerAlertAbove) =>
									setForm((f) => ({ ...f, playerAlertAbove }))
								}
								value={form.playerAlertAbove}
							/>
							<div className="flex flex-wrap gap-4">
								{toggle("enabled", "Enabled")}
								{toggle("featured", "Featured")}
								{toggle("locked", "Locked")}
							</div>
							<Button busy={save.isPending} type="submit">
								Save
							</Button>
						</FieldGroup>
					</form>
				</DialogContent>
			</Dialog>
			{pluginToken.dialogs}
		</div>
	);
}
