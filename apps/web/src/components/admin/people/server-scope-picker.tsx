"use client";

import type { StaffServerChoices } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { api } from "@/lib/api-client";

import { SERVER_CHOICES_KEY } from "./server-scope";

/** The servers and modes a ban or a grant can be limited to (mod+). */
export function useServerChoices(enabled = true) {
	return useQuery({
		enabled,
		queryFn: () => api.get<StaffServerChoices>("/api/admin/staff/servers"),
		queryKey: SERVER_CHOICES_KEY,
		staleTime: 60_000,
	});
}

const ROW =
	"flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint has-data-disabled:cursor-not-allowed has-data-disabled:opacity-60";

function Choice({
	children,
	id,
	title,
	value,
}: {
	children: ReactNode;
	id: string;
	title: string;
	value: string;
}) {
	return (
		<label
			className="flex cursor-pointer gap-3 rounded-xl bg-tint px-3.5 py-3 has-data-checked:bg-tint-strong"
			htmlFor={id}
		>
			<RadioGroupItem className="mt-0.5" id={id} value={value} />
			<span className="min-w-0">
				<span className="block font-medium text-sm">{title}</span>
				<span className="block text-muted-foreground text-xs">{children}</span>
			</span>
		</label>
	);
}

function Tick({
	checked,
	disabled,
	hint,
	id,
	label,
	onChange,
}: {
	checked: boolean;
	disabled?: boolean;
	hint: ReactNode;
	id: string;
	label: string;
	onChange: (next: boolean) => void;
}) {
	return (
		<label className={ROW} htmlFor={id}>
			<Checkbox
				checked={checked}
				disabled={disabled}
				id={id}
				onCheckedChange={(next) => onChange(next === true)}
			/>
			<span className="min-w-0 flex-1 truncate">{label}</span>
			<span className="shrink-0 text-muted-foreground text-xs">{hint}</span>
		</label>
	);
}

/**
 * All servers, or chosen modes and servers. `all` and `picked` are owned by
 * the form; `error` is shown under the list.
 */
export function ServerScopePicker({
	all,
	allHint,
	disabled,
	error,
	idPrefix,
	onAllChange,
	onPickedChange,
	picked,
	someHint,
}: {
	all: boolean;
	allHint: string;
	disabled?: boolean;
	error?: ReactNode;
	idPrefix: string;
	onAllChange: (all: boolean) => void;
	onPickedChange: (picked: string[]) => void;
	picked: readonly string[];
	someHint: string;
}) {
	const choices = useServerChoices();
	const toggle = (id: string, on: boolean) =>
		onPickedChange(
			on ? [...new Set([...picked, id])] : picked.filter((p) => p !== id)
		);
	return (
		<div className="grid gap-2">
			<RadioGroup
				disabled={disabled}
				onValueChange={(v) => onAllChange(v === "all")}
				value={all ? "all" : "some"}
			>
				<Choice id={`${idPrefix}-all`} title="All servers" value="all">
					{allHint}
				</Choice>
				<Choice id={`${idPrefix}-some`} title="Chosen servers" value="some">
					{someHint}
				</Choice>
			</RadioGroup>
			{all ? null : (
				<>
					<ScopeLists
						choices={choices}
						disabled={disabled}
						idPrefix={idPrefix}
						picked={picked}
						toggle={toggle}
					/>
					{error}
				</>
			)}
		</div>
	);
}

function ScopeLists({
	choices,
	disabled,
	idPrefix,
	picked,
	toggle,
}: {
	choices: ReturnType<typeof useServerChoices>;
	disabled?: boolean;
	idPrefix: string;
	picked: readonly string[];
	toggle: (id: string, on: boolean) => void;
}) {
	if (choices.isPending) {
		return (
			<p className="flex items-center gap-2 px-2 text-muted-foreground text-sm">
				<Spinner /> Loading the servers
			</p>
		);
	}
	if (choices.error || !choices.data) {
		return (
			<div className="flex flex-wrap items-center gap-2 rounded-lg bg-tint p-3 text-sm">
				<span>Could not load the servers.</span>
				<Button
					onClick={() => choices.refetch()}
					size="sm"
					type="button"
					variant="outline"
				>
					Try again
				</Button>
			</div>
		);
	}
	const { modes, servers } = choices.data;
	if (modes.length === 0 && servers.length === 0) {
		return (
			<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
				No game servers are listed yet. Choose All servers.
			</p>
		);
	}
	return (
		<div className="grid gap-3 rounded-xl bg-tint p-2">
			{modes.length > 0 ? (
				<fieldset className="grid gap-0.5">
					<legend className="px-2 pb-1 font-medium text-muted-foreground text-xs">
						Modes (every server of the mode, also ones added later)
					</legend>
					{modes.map((m) => (
						<Tick
							checked={picked.includes(m.id)}
							disabled={disabled}
							hint={`${m.count} ${m.count === 1 ? "server" : "servers"}`}
							id={`${idPrefix}-${m.id}`}
							key={m.id}
							label={m.label}
							onChange={(on) => toggle(m.id, on)}
						/>
					))}
				</fieldset>
			) : null}
			{servers.length > 0 ? (
				<fieldset className="grid gap-0.5">
					<legend className="px-2 pb-1 font-medium text-muted-foreground text-xs">
						Servers
					</legend>
					{servers.map((s) => (
						<Tick
							checked={picked.includes(s.id)}
							disabled={disabled}
							hint={
								<span className="inline-flex items-center gap-1.5">
									<span
										aria-hidden
										className={cn(
											"size-2 rounded-full",
											s.live ? "bg-success" : "bg-muted-foreground/40"
										)}
									/>
									{s.live ? "Online" : "Offline"}
								</span>
							}
							id={`${idPrefix}-${s.id}`}
							key={s.id}
							label={`#${s.label} ${s.name}`}
							onChange={(on) => toggle(s.id, on)}
						/>
					))}
				</fieldset>
			) : null}
		</div>
	);
}
