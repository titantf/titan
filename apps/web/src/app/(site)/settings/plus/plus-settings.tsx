"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Input } from "@hype/ui/components/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	InputGroupText,
} from "@hype/ui/components/input-group";
import { Label } from "@hype/ui/components/label";
import { SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { TRAIL_OPTIONS } from "@/components/core/options";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import { useSaveSettings, useSettings } from "@/components/core/use-settings";
import { formatDate } from "@/lib/format";

const HEX = /^[0-9a-f]{6}$/i;

function ColorField({
	id,
	label,
	value,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<div className="flex gap-2">
				<ColorPicker
					className="w-10"
					label={label}
					onValueChange={(hex) => onChange(hex.slice(1).toUpperCase())}
					value={HEX.test(value) ? value : null}
				/>
				<Input
					aria-invalid={value !== "" && !HEX.test(value)}
					className="font-mono"
					id={id}
					maxLength={7}
					onChange={(e) =>
						onChange(e.target.value.replace("#", "").toUpperCase())
					}
					placeholder="none"
					value={value}
				/>
			</div>
		</div>
	);
}

export function PlusSettings() {
	const { data, isPending } = useSettings();
	if (isPending || !data) {
		return <SettingsSkeleton rows={2} />;
	}
	if (!data.plus.active) {
		return (
			<SettingsCard description="Cosmetic perks for supporters." title="Titan+">
				<div className="flex flex-col items-start gap-3 py-4">
					<p className="text-muted-foreground text-sm">
						Custom profile URL and banner, name colour, in-game title, trails
						and target HUD colour are available to Titan+ members, from US$2.29
						/ month.
					</p>
					<Link className={buttonVariants({ size: "sm" })} href="/plus">
						<SparklesIcon />
						Get Titan+
					</Link>
				</div>
			</SettingsCard>
		);
	}
	return <PlusForm data={data} />;
}

function PlusForm({ data }: { data: SettingsResponse }) {
	const [form, setForm] = useState(data.plus);
	const save = useSaveSettings("plus");
	const colorsOk = [
		form.nameColor,
		form.customTitleColor,
		form.trailColor,
		form.targetHudColor,
	].every((v) => v === "" || HEX.test(v));
	const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
		setForm({ ...form, [key]: value });
	return (
		<form
			className="space-y-4"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate({
					background: form.background,
					customTitle: form.customTitle,
					customTitleColor: form.customTitleColor,
					customUrl: form.customUrl,
					nameColor: form.nameColor,
					targetHudColor: form.targetHudColor,
					trailColor: form.trailColor,
					trailType: form.trailType,
				});
			}}
		>
			<SettingsCard
				description={
					data.plus.plusUntil
						? `Active until ${formatDate(data.plus.plusUntil)}.`
						: "Active."
				}
				title="Profile"
			>
				<div className="grid gap-4 py-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="custom-url">Profile URL</Label>
						<InputGroup>
							<InputGroupAddon>
								<InputGroupText className="font-mono text-xs">
									/p/
								</InputGroupText>
							</InputGroupAddon>
							<InputGroupInput
								id="custom-url"
								maxLength={32}
								onChange={(e) =>
									set("customUrl", e.target.value.replace(/[^a-z0-9]/gi, ""))
								}
								placeholder="yourname"
								value={form.customUrl}
							/>
						</InputGroup>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor="banner">Profile banner (https image URL)</Label>
						<Input
							id="banner"
							maxLength={512}
							onChange={(e) => set("background", e.target.value.trim())}
							placeholder="https://…"
							type="url"
							value={form.background}
						/>
					</div>
					<ColorField
						id="name-color"
						label="Name colour"
						onChange={(v) => set("nameColor", v)}
						value={form.nameColor}
					/>
				</div>
				<SettingRow label="Preview">
					<span
						className="font-medium"
						style={
							HEX.test(form.nameColor)
								? { color: `#${form.nameColor}` }
								: undefined
						}
					>
						{data.identity.name}
					</span>
				</SettingRow>
			</SettingsCard>
			<SettingsCard description="Shown on the game servers." title="In-game">
				<div className="grid gap-4 py-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="custom-title">Custom title</Label>
						<Input
							id="custom-title"
							maxLength={32}
							onChange={(e) => set("customTitle", e.target.value)}
							placeholder="Supporter"
							value={form.customTitle}
						/>
					</div>
					<ColorField
						id="title-color"
						label="Title colour"
						onChange={(v) => set("customTitleColor", v)}
						value={form.customTitleColor}
					/>
					<ColorField
						id="trail-color"
						label="Trail colour"
						onChange={(v) => set("trailColor", v)}
						value={form.trailColor}
					/>
					<ColorField
						id="hud-color"
						label="Target HUD colour"
						onChange={(v) => set("targetHudColor", v)}
						value={form.targetHudColor}
					/>
				</div>
				<SettingRow label="Trail">
					<OptionSelect
						aria-label="Trail"
						onChange={(v) => set("trailType", Number(v))}
						options={TRAIL_OPTIONS}
						value={form.trailType}
					/>
				</SettingRow>
				<SettingRow label="Preview">
					<span className="font-mono text-sm">
						{form.customTitle ? (
							<span
								style={
									HEX.test(form.customTitleColor)
										? { color: `#${form.customTitleColor}` }
										: undefined
								}
							>
								[{form.customTitle}]{" "}
							</span>
						) : null}
						<span
							style={
								HEX.test(form.nameColor)
									? { color: `#${form.nameColor}` }
									: undefined
							}
						>
							{data.identity.name}
						</span>
						: gg
					</span>
				</SettingRow>
			</SettingsCard>
			<div className="flex justify-end">
				<Button disabled={!colorsOk || save.isPending} type="submit">
					Save Titan+ settings
				</Button>
			</div>
		</form>
	);
}
