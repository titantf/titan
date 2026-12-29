"use client";

import type { SponsoredServerPanel } from "@hype/contracts/sponsored-server-panel";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useId, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";

import { sponsoredApi, useSavePanel } from "./panel-queries";

/** What a switch does, before it happens. */
function switchText(
	{ template, templates }: SponsoredServerPanel,
	next: string
): string {
	const parts = [
		`The server takes the maps, plugins and settings of ${next} at its next map change. Settings you changed on this page stay.`,
	];
	if (template && !templates.some(({ id }) => id === template.id)) {
		parts.push(
			`${template.name} is not in the list, so only staff can put the server back on it.`
		);
	}
	return parts.join(" ");
}

/** The template of the server, and the ones it can switch to. */
export function SponsoredTemplatePanel({
	server,
}: {
	server: SponsoredServerPanel;
}) {
	const id = useId();
	const [picked, setPicked] = useState("");
	const { template, templates } = server;
	const choices = templates.filter((item) => item.id !== template?.id);
	const next = choices.find((item) => item.id === picked);
	const save = useSavePanel(server.id, {
		done: (panel) =>
			`The server is now on ${panel.template?.name ?? "the new template"}`,
		failed: "Could not switch the template",
		request: (templateId: string) =>
			api.put<SponsoredServerPanel>(sponsoredApi(server.id, "/template"), {
				templateId,
			}),
	});
	return (
		<Panel aria-label="Template">
			<PanelTitle
				hint={
					template
						? `Now on ${template.name}.`
						: "This server has its own setup, made by staff."
				}
				title="Template"
			/>
			<p className="mt-2 text-muted-foreground text-sm">
				A template is a ready-made server: its maps, plugins and settings.
				Switching is free.
			</p>
			{choices.length > 0 ? (
				<div className="mt-4 flex flex-wrap items-end gap-3">
					<Field className="min-w-0 flex-1 basis-60">
						<FieldLabel htmlFor={id}>Switch to</FieldLabel>
						<OptionSelect
							disabled={save.isPending}
							id={id}
							onValueChange={setPicked}
							options={choices.map((item) => ({
								label: item.name,
								note: item.mapPool ? `Maps: ${item.mapPool}` : null,
								value: item.id,
							}))}
							placeholder="Pick a template"
							value={next?.id ?? ""}
						/>
					</Field>
					<ConfirmButton
						busy={save.isPending}
						confirmLabel="Switch"
						description={next ? switchText(server, next.name) : undefined}
						disabled={!next}
						onConfirm={() => {
							if (next) {
								save.mutate(next.id);
							}
						}}
						size="default"
						title={next ? `Switch to ${next.name}?` : "Switch the template?"}
					>
						Switch
					</ConfirmButton>
					{next?.description ? (
						<p className="basis-full text-muted-foreground text-sm">
							{next.description}
						</p>
					) : null}
				</div>
			) : (
				<p className="mt-2 text-muted-foreground text-sm">
					There is no other template to pick right now.
				</p>
			)}
		</Panel>
	);
}
