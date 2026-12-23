"use client";

import type { DiscordEventValues } from "@hype/contracts/events";
import { Button } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { ApiError, api } from "@/lib/api-client";
import { isSubmitEnter } from "@/lib/keys";
import { toast } from "@/lib/toast";

import { FieldBox } from "./event-form-fields";

/**
 * Fills the event form from a Discord event: paste its link, press Fill in.
 * The link itself is not saved, so it never stops the form from being sent.
 */
export function EventDiscordField({
	onFill,
}: {
	onFill: (event: DiscordEventValues) => void;
}) {
	const [link, setLink] = useState("");
	const address = link.trim();
	const read = useMutation({
		mutationFn: () =>
			api.get<DiscordEventValues>("/api/events/discord", { link: address }),
		onSuccess: (event) => {
			onFill(event);
			toast.success("Filled in from Discord. Check it before you save.");
		},
	});
	const fill = () => {
		if (address && !read.isPending) {
			read.mutate();
		}
	};
	const message =
		read.error instanceof ApiError
			? read.error.message
			: "Could not read the Discord event. Try again.";
	return (
		<FieldBox
			error={
				read.isError ? (
					<FieldError id="discord-link-error">{message}</FieldError>
				) : null
			}
			htmlFor="discord-link"
			label="Fill in from a Discord event"
			note="In Discord, open the event's menu and choose Copy Event Link. Its title, time, banner and details replace what is in this form."
			wide
		>
			<div className="flex gap-2">
				<Input
					aria-describedby={read.isError ? "discord-link-error" : undefined}
					aria-invalid={read.isError || undefined}
					autoComplete="off"
					id="discord-link"
					inputMode="url"
					maxLength={300}
					onChange={(e) => {
						setLink(e.target.value);
						read.reset();
					}}
					onKeyDown={(e) => {
						// Enter fills the form in; it must not send it.
						if (isSubmitEnter(e)) {
							e.preventDefault();
							fill();
						}
					}}
					placeholder="https://discord.gg/...?event=..."
					spellCheck={false}
					value={link}
				/>
				<Button
					disabled={!address || read.isPending}
					onClick={fill}
					type="button"
					variant="secondary"
				>
					{read.isPending ? "Reading…" : "Fill in"}
				</Button>
			</div>
		</FieldBox>
	);
}
