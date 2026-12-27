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
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { ListState } from "../list-state";
import { PlayerAlertField } from "./player-alert-field";
import { REGIONS } from "./regions";
import {
	REGISTRY_FILTERS,
	REGISTRY_SORTS,
	type RegistryServer,
	registryText,
} from "./registry-list";
import { RegistryRow } from "./registry-row";
import { TokenDialog } from "./token-dialog";

const KEY = ["servers", "admin", "registry"] as const;

const EMPTY = {
	address: "",
	alias: "",
	countryId: "",
	enabled: true,
	featured: false,
	flagId: "",
	host: "",
	locked: false,
	nodeId: "",
	pingUrl: "",
	playerAlertAbove: "",
	region: "SEA",
	tags: "",
};
type FormState = typeof EMPTY;

/** A server's settings as the form shows them. */
const formOf = (s: RegistryServer): FormState => ({
	address: s.address,
	alias: s.alias,
	countryId: s.countryId,
	enabled: s.enabled,
	featured: s.featured,
	flagId: s.flagId,
	host: s.host,
	locked: s.locked,
	nodeId: s.nodeId,
	pingUrl: s.pingUrl,
	playerAlertAbove: `${s.playerAlertAbove ?? ""}`,
	region: s.region,
	tags: s.tags.join(", "),
});

/** Game server registry (legacy heartbeat_nodes; legacy edited it in MySQL). */
export function RegistryPanel({ role }: { role: string }) {
	const queryClient = useQueryClient();
	const registry = useQuery({
		queryFn: () =>
			api.get<{ items: RegistryServer[] }>("/api/servers/admin/registry"),
		queryKey: KEY,
	});
	const { shown, tools } = useListTools({
		filters: REGISTRY_FILTERS,
		rows: registry.data?.items,
		sorts: REGISTRY_SORTS,
		textOf: registryText,
	});
	const [editing, setEditing] = useState<string | "new" | null>(null);
	const [form, setForm] = useState<FormState>(EMPTY);
	const formErrors = useFormErrors();
	const [token, setToken] = useState<string | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
	const onError = (e: Error) => toast.error(errorMessage(e, "Request failed"));

	const save = useMutation({
		mutationFn: () => {
			const body = {
				...form,
				playerAlertAbove: playerAlertNumber(form.playerAlertAbove),
				tags: form.tags
					.split(",")
					.map((t) => t.trim())
					.filter(Boolean),
			};
			return editing === "new"
				? api.post<{ token: string }>("/api/servers/admin/registry", body)
				: api.patch<{ token?: string }>(
						`/api/servers/admin/registry/${editing}`,
						body
					);
		},
		onError,
		onSuccess: (res) => {
			toast.success("Saved");
			setEditing(null);
			if (res.token) {
				setToken(res.token);
			}
			refresh();
		},
	});
	const rotate = useMutation({
		mutationFn: ({ id, revoke }: { id: string; revoke: boolean }) =>
			api.post<{ token: string }>(`/api/servers/admin/registry/${id}/token`, {
				revoke,
			}),
		onError,
		onSuccess: (res) => {
			setToken(res.token);
			refresh();
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`/api/servers/admin/registry/${id}`),
		onError,
		onSuccess: refresh,
	});

	const text = (key: keyof FormState, label: string, placeholder = "") => (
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
						setForm(EMPTY);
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
					placeholder="Name, number, address, country or tag"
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
										setEditing(s.id);
									}}
									onToken={(revoke) => rotate.mutate({ id: s.id, revoke })}
									removing={remove.isPending}
									root={hasRole(role, "root")}
									rotating={rotate.isPending}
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
							() => save.mutate(),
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
			<TokenDialog onClose={() => setToken(null)} token={token} />
		</div>
	);
}
