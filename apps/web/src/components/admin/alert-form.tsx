"use client";

import type { SiteAlert, SiteAlertColor } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { ActionNotice } from "./action-notice";
import { alertPayload, newerAlert } from "./alert-draft";
import { StaffTime } from "./kit/staff-time";
import { errorMessage, Section } from "./shared";
import { SimpleSelect } from "./simple-select";
import { SiteAlertCard } from "./site-alert-deck";

const COLORS: { label: string; value: SiteAlertColor }[] = [
	{ label: "Random animated gradient", value: "gradient" },
	{ label: "Primary", value: "primary" },
	{ label: "Blue", value: "info" },
	{ label: "Orange", value: "warning" },
	{ label: "Red", value: "danger" },
	{ label: "Green", value: "success" },
	{ label: "Light", value: "light" },
	{ label: "Dark", value: "dark" },
];

const VIDEO_TYPES = [
	{ label: "None", value: "none" },
	{ label: "Twitch", value: "twitch" },
	{ label: "YouTube", value: "youtube" },
] as const;

/** Editor for one site alert (legacy alert.php forms). */
export function AlertForm({
	initial,
	title,
	description,
}: {
	initial: SiteAlert;
	title: string;
	description: string;
}) {
	const [form, setForm] = useState(initial);
	const set = <K extends keyof SiteAlert>(key: K, value: SiteAlert[K]) =>
		setForm((f) => ({ ...f, [key]: value }));
	const colors =
		initial.key === "home"
			? COLORS.filter((c) => c.value !== "gradient")
			: COLORS;

	// Render the preview once typing pauses (not on every keystroke).
	const deferredMessage = useDebouncedValue(form.message, 400);
	const preview = useQuery({
		enabled: deferredMessage.trim().length > 0,
		placeholderData: (prev) => prev,
		queryFn: () =>
			api.post<{ html: string }>("/api/admin/preview", {
				markdown: deferredMessage,
			}),
		queryKey: ["admin", "preview", deferredMessage],
		staleTime: Number.POSITIVE_INFINITY,
	});

	const save = useMutation({
		mutationFn: () =>
			api.put<SiteAlert>(
				`/api/admin/alerts/${initial.key}`,
				alertPayload(form)
			),
		onError: (e) => {
			if (!newerAlert(e)) {
				toast.error(errorMessage(e));
			}
		},
		onSuccess: (saved) => {
			setForm(saved);
			toast.success(
				saved.active
					? "Alert updated. Everyone sees it again."
					: "Alert cleared"
			);
		},
	});

	const newer = newerAlert(save.error);
	const active = form.title.trim() !== "" && form.message.trim() !== "";
	const previewAlert: SiteAlert = {
		...form,
		messageHtml: form.message.trim() ? (preview.data?.html ?? "") : "",
	};

	return (
		<Section
			actions={
				<span className="text-muted-foreground text-xs">
					Last updated{" "}
					<StaffTime
						className="inline-block"
						date={form.version}
						relative={false}
					/>
				</span>
			}
			description={description}
			title={title}
		>
			<div className="space-y-4 rounded-xl bg-card p-4">
				{active ? (
					<SiteAlertCard alert={previewAlert} className="max-w-80" />
				) : (
					<div className="rounded-lg bg-tint p-4 text-center text-muted-foreground text-sm">
						Hidden. Set a title and a message to show this alert.
					</div>
				)}
				<div className="grid gap-4 md:grid-cols-2">
					<Field>
						<FieldLabel htmlFor={`${initial.key}-color`}>Colour</FieldLabel>
						<SimpleSelect
							id={`${initial.key}-color`}
							onChange={(v) => set("color", v)}
							options={colors}
							value={form.color}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${initial.key}-bg`}>
							Background image
						</FieldLabel>
						<Input
							id={`${initial.key}-bg`}
							onChange={(e) => set("background", e.target.value)}
							placeholder="https://…"
							value={form.background}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${initial.key}-title`}>Title</FieldLabel>
						<Input
							id={`${initial.key}-title`}
							maxLength={200}
							onChange={(e) => set("title", e.target.value)}
							value={form.title}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${initial.key}-icon`}>Icon</FieldLabel>
						<Input
							id={`${initial.key}-icon`}
							onChange={(e) => set("icon", e.target.value)}
							placeholder="bullhorn"
							value={form.icon}
						/>
					</Field>
					<Field className="md:col-span-2">
						<FieldLabel htmlFor={`${initial.key}-msg`}>Message</FieldLabel>
						<Textarea
							className="font-mono text-xs"
							id={`${initial.key}-msg`}
							maxLength={5000}
							onChange={(e) => set("message", e.target.value)}
							rows={5}
							value={form.message}
						/>
						<FieldDescription>
							Markdown. A link on a line of its own becomes the card's button.
							Leave title or message empty to remove the alert.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${initial.key}-vt`}>Video</FieldLabel>
						<SimpleSelect
							id={`${initial.key}-vt`}
							onChange={(v) => set("videoType", v)}
							options={VIDEO_TYPES}
							value={form.videoType}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${initial.key}-vl`}>
							{form.videoType === "youtube"
								? "YouTube video id"
								: "Twitch username"}
						</FieldLabel>
						<Input
							disabled={form.videoType === "none"}
							id={`${initial.key}-vl`}
							onChange={(e) => set("videoLink", e.target.value)}
							value={form.videoLink}
						/>
					</Field>
				</div>
				{newer ? (
					<ActionNotice
						action="Load the new version"
						onAction={() => {
							setForm(newer);
							save.reset();
						}}
						title="This alert was saved again"
					>
						Somebody saved it after you opened this page, so your text is not
						saved. Copy what you want to keep, then load the new version.
					</ActionNotice>
				) : null}
				<div className="flex justify-end">
					<Button busy={save.isPending} onClick={() => save.mutate()}>
						Update
					</Button>
				</div>
			</div>
		</Section>
	);
}
