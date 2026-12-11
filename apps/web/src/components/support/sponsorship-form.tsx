"use client";

import {
	CREATOR_HANDLE_HINT,
	CREATOR_HANDLE_PATTERN,
} from "@hype/contracts/creator-limits";
import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api-client";

import { useSubmit } from "./use-submit";

export function YoutubeSponsorshipForm() {
	const router = useRouter();
	const [link, setLink] = useState("");
	const [handle, setHandle] = useState("");
	const [description, setDescription] = useState("");
	const submit = useSubmit(
		() =>
			api.post<{ number: number }>("/api/support/sponsorships/youtube", {
				description,
				link,
				youtubeHandle: handle,
			}),
		{
			onSuccess: () => router.push("/sponsorship" as Route),
			success: "Your sponsorship request has been submitted.",
		}
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				submit.mutate(undefined);
			}}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="sp-link">Link</FieldLabel>
					<Input
						id="sp-link"
						maxLength={300}
						onChange={(e) => setLink(e.target.value)}
						placeholder="https://www.youtube.com/watch?v=…"
						required
						type="url"
						value={link}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="sp-handle">YouTube channel handle</FieldLabel>
					<Input
						autoComplete="off"
						id="sp-handle"
						maxLength={129}
						onChange={(e) => setHandle(e.target.value)}
						pattern={CREATOR_HANDLE_PATTERN}
						placeholder="@YourChannel"
						required
						title={CREATOR_HANDLE_HINT}
						value={handle}
					/>
					<FieldDescription>
						The channel the video is on. An approved sponsorship gives your
						Steam account the YouTuber chat tag on our servers.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="sp-description">Description</FieldLabel>
					<Textarea
						id="sp-description"
						maxLength={8000}
						onChange={(e) => setDescription(e.target.value)}
						placeholder="Give a brief description of what the video is about"
						required
						rows={6}
						value={description}
					/>
				</Field>
				<div className="bg-tint text-muted-foreground rounded-xl p-3 text-xs">
					<p className="text-foreground mb-1 font-medium">Submission</p>
					By requesting a sponsorship, you acknowledge that the information
					submitted is written to the best of your knowledge, and does not
					contain false or misleading information. If you are found to be
					abusing this feature, you will receive a severe penalty.
				</div>
				<div className="flex justify-end">
					<Button disabled={submit.isPending} type="submit">
						{submit.isPending ? "Submitting…" : "Submit request"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
