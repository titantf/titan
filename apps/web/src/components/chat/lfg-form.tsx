"use client";

import type { LfgTagsResponse } from "@hype/contracts/chat";
import {
	LFG_DESCRIPTION_MAX,
	LFG_MAX_TAGS,
	LFG_TITLE_MAX,
} from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Slider } from "@hype/ui/components/slider";
import { Spinner } from "@hype/ui/components/spinner";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

/** Create-party form (legacy lfg/new). */
export function LfgForm({ options }: { options: LfgTagsResponse }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [players, setPlayers] = useState(options.players.default);
	const [voice, setVoice] = useState(false);
	const [tags, setTags] = useState<string[]>([]);

	const toggleTag = (tag: string) =>
		setTags((prev) => {
			if (prev.includes(tag)) {
				return prev.filter((t) => t !== tag);
			}
			return prev.length >= LFG_MAX_TAGS ? prev : [...prev, tag];
		});

	const attempt = useAttemptKey();
	const create = useMutation({
		mutationFn: () => {
			const body = { description, players, tags, title, voice };
			return api.post<{ id: string }>("/api/chat/lfg", body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error) =>
			toast.error(
				error instanceof ApiError && error.code === "RATE_LIMITED"
					? "You are creating parties too quickly. Try again later."
					: error.message
			),
		onSuccess: () => {
			attempt.reset();
			toast.success("Party created.");
			// The Play page list and "Invite to party" know it at once.
			queryClient.invalidateQueries({ queryKey: ["lfg"] });
			router.push("/servers/parties");
			router.refresh();
		},
	});

	const form = useFormErrors();
	const submit = form.onSubmit(
		() => create.mutate(),
		() => ({ "party-title": title.trim() ? null : "Enter a title." })
	);

	return (
		<Card>
			<CardContent>
				<form noValidate onSubmit={submit}>
					<FieldGroup>
						<FieldSet>
							<FieldLegend variant="label">Tags</FieldLegend>
							<FieldDescription>
								{tags.length > 0
									? tags.join(", ")
									: "Pick the game modes you want to play."}
							</FieldDescription>
							<div className="space-y-3">
								{options.groups.map((group) => (
									<div className="space-y-1.5" key={group.label}>
										<p className="font-medium text-muted-foreground text-xs">
											{group.label}
										</p>
										<div className="flex flex-wrap gap-1.5">
											{group.tags.map((tag) => {
												const on = tags.includes(tag);
												return (
													<button
														aria-pressed={on}
														className={cn(
															"h-6 rounded-md border px-2 text-xs transition-colors",
															on
																? "border-foreground bg-foreground text-background"
																: "hover:bg-muted"
														)}
														key={tag}
														onClick={() => toggleTag(tag)}
														type="button"
													>
														{tag}
													</button>
												);
											})}
										</div>
									</div>
								))}
							</div>
						</FieldSet>
						<Field>
							<FieldLabel htmlFor="party-title">Title</FieldLabel>
							<Input
								id="party-title"
								maxLength={LFG_TITLE_MAX}
								onChange={(e) => {
									setTitle(e.target.value);
									form.clear("party-title");
								}}
								placeholder="Tryhard Tuesdays"
								value={title}
								{...form.invalid("party-title")}
							/>
							{form.error("party-title")}
						</Field>
						<Field>
							<FieldLabel htmlFor="party-description">Description</FieldLabel>
							<Textarea
								id="party-description"
								maxLength={LFG_DESCRIPTION_MAX}
								onChange={(e) => setDescription(e.target.value)}
								placeholder="(Optional) I would love friendly players."
								rows={5}
								value={description}
							/>
						</Field>
						<Field>
							<FieldLabel>
								Players needed
								<span className="ml-auto font-mono tabular-nums">
									{players}
								</span>
							</FieldLabel>
							<Slider
								max={options.players.max}
								min={options.players.min}
								onValueChange={(value) =>
									setPlayers(
										Array.isArray(value) ? (value[0] ?? players) : value
									)
								}
								step={1}
								thumbLabel="Players needed"
								value={[players]}
							/>
						</Field>
						<Field orientation="horizontal">
							<Checkbox
								checked={voice}
								id="party-voice"
								onCheckedChange={(checked) => setVoice(checked === true)}
							/>
							<div className="space-y-1">
								<FieldLabel htmlFor="party-voice">Voice</FieldLabel>
								<FieldDescription>
									Check this if you require party members to use voice chat.
								</FieldDescription>
							</div>
						</Field>
						<div>
							<Button disabled={create.isPending} type="submit">
								{create.isPending ? <Spinner /> : null} Create party
							</Button>
						</div>
					</FieldGroup>
				</form>
			</CardContent>
		</Card>
	);
}
