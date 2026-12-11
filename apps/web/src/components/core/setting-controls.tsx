"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import type { Option, SettingSection } from "./options";

/** One settings line: label + description on the left, control on the right. */
export function SettingRow({
	label,
	description,
	badge,
	children,
	className,
}: {
	label: ReactNode;
	description?: ReactNode;
	badge?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6",
				className
			)}
		>
			<div className="min-w-0 space-y-0.5">
				<div className="flex items-center gap-2 text-sm font-medium">
					{label}
					{badge}
				</div>
				{description ? (
					<p className="text-muted-foreground text-xs">{description}</p>
				) : null}
			</div>
			<div className="flex shrink-0 items-center gap-2">{children}</div>
		</div>
	);
}

export function OptionSelect({
	value,
	options,
	onChange,
	disabled,
	className,
	"aria-label": ariaLabel,
}: {
	value: number | string;
	options: Option[];
	onChange: (value: number | string) => void;
	disabled?: boolean;
	className?: string;
	"aria-label"?: string;
}) {
	return (
		<Select
			disabled={disabled}
			items={options.map((o) => ({ label: o.label, value: String(o.value) }))}
			onValueChange={(next) => {
				const match = options.find((o) => String(o.value) === next);
				if (match) {
					onChange(match.value);
				}
			}}
			value={String(value)}
		>
			<SelectTrigger
				aria-label={ariaLabel}
				className={cn("min-w-40", className)}
				size="sm"
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{options.map((o) => (
					<SelectItem key={String(o.value)} value={String(o.value)}>
						{o.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

export function SettingsCard({
	title,
	description,
	children,
	id,
	action,
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	id?: string;
	action?: ReactNode;
}) {
	return (
		<Card className="scroll-mt-20" id={id} size="sm">
			<CardHeader>
				<div className="flex items-start justify-between gap-3">
					<div className="space-y-1">
						<CardTitle>{title}</CardTitle>
						{description ? (
							<CardDescription>{description}</CardDescription>
						) : null}
					</div>
					{action}
				</div>
			</CardHeader>
			<CardContent className="divide-y">{children}</CardContent>
		</Card>
	);
}

/** A data-driven section of switches/selects that save on change. */
export function AutoSaveSection({
	section,
	values,
	onChange,
	disabled,
	isOptionDisabled,
}: {
	section: SettingSection;
	values: Record<string, unknown>;
	onChange: (key: string, value: boolean | number | string) => void;
	disabled?: boolean;
	isOptionDisabled?: (key: string, value: number | string) => boolean;
}) {
	return (
		<SettingsCard
			description={section.description}
			id={section.id}
			title={section.title}
		>
			{section.items.map((item) => {
				const raw = values[item.key];
				if (item.type === "switch") {
					const checked = item.inverted ? !raw : Boolean(raw);
					return (
						<SettingRow
							badge={
								item.seasonal ? (
									<Badge variant="secondary">Seasonal</Badge>
								) : undefined
							}
							description={item.description}
							key={item.key}
							label={item.label}
						>
							<Switch
								aria-label={item.label}
								checked={checked}
								disabled={disabled}
								onCheckedChange={(next) =>
									onChange(item.key, item.inverted ? !next : next)
								}
							/>
						</SettingRow>
					);
				}
				const options = (item.options ?? []).filter(
					(o) => !isOptionDisabled?.(item.key, o.value) || o.value === raw
				);
				return (
					<SettingRow
						description={item.description}
						key={item.key}
						label={item.label}
					>
						<OptionSelect
							aria-label={item.label}
							disabled={disabled}
							onChange={(v) => onChange(item.key, v)}
							options={options}
							value={
								(raw as number | string | undefined) ?? options[0]?.value ?? ""
							}
						/>
					</SettingRow>
				);
			})}
		</SettingsCard>
	);
}

export function SettingsSkeleton({ rows = 4 }: { rows?: number }) {
	return (
		<div className="space-y-3">
			{Array.from({ length: rows }, (_, i) => `skeleton-${i}`).map((key) => (
				<Skeleton className="h-24 w-full" key={key} />
			))}
		</div>
	);
}
