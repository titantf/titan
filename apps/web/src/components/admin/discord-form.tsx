"use client";

import type { DiscordChannelOption } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { SendIcon, ShuffleIcon } from "lucide-react";
import { useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { api, newIdempotencyKey } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { ActionNotice } from "./action-notice";
import { unclearPost } from "./discord-post";
import { errorMessage } from "./shared";
import { SimpleSelect } from "./simple-select";

const HEX = /^#[0-9a-f]{6}$/i;

const randomHex = () =>
	`#${Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) =>
		b.toString(16).padStart(2, "0")
	).join("")}`;

/** Legacy discord.php: post an embed to #news / #rules / #updates. */
export function DiscordForm({
	channels,
	defaultColor,
}: {
	channels: DiscordChannelOption[];
	defaultColor: string;
}) {
	const firstConfigured = channels.find((c) => c.configured)?.key ?? "news";
	const [channel, setChannel] =
		useState<DiscordChannelOption["key"]>(firstConfigured);
	const [title, setTitle] = useState("");
	const [message, setMessage] = useState("");
	const [url, setUrl] = useState("");
	const [thumbnail, setThumbnail] = useState("");
	const [color, setColor] = useState(defaultColor);

	const selected = channels.find((c) => c.key === channel);
	const valid =
		title.trim() !== "" &&
		message.trim() !== "" &&
		HEX.test(color) &&
		selected?.configured === true;

	const post = useMutation({
		// Only `again` posts a text once more that may already be out.
		mutationFn: ({ again }: { again: boolean }) =>
			api.post(
				"/api/admin/discord/announce",
				{
					channel,
					color,
					message: message.trim(),
					thumbnail: thumbnail.trim() || undefined,
					title: title.trim(),
					url: url.trim() || undefined,
				},
				again ? { idempotencyKey: newIdempotencyKey() } : {}
			),
		onError: (e) => {
			if (!unclearPost(e)) {
				toast.error(errorMessage(e));
			}
		},
		onSuccess: () => {
			toast.success(`Posted to ${selected?.label ?? channel}`);
			setTitle("");
			setMessage("");
			setUrl("");
			setThumbnail("");
		},
	});

	const unclear = unclearPost(post.error);

	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_360px]">
			<div className="space-y-4 rounded-xl bg-card p-4">
				<div
					className="grid gap-4 md:grid-cols-2"
					// On its way: words typed now would be gone when the form empties.
					inert={post.isPending}
				>
					<Field>
						<FieldLabel htmlFor="dc-channel">Channel *</FieldLabel>
						<SimpleSelect
							id="dc-channel"
							onChange={setChannel}
							options={channels.map((c) => ({
								label: c.configured ? c.label : `${c.label} (not set up)`,
								value: c.key,
							}))}
							value={channel}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="dc-color">Colour *</FieldLabel>
						<div className="flex gap-2">
							<ColorPicker
								className="w-10"
								label="Colour"
								onValueChange={setColor}
								value={HEX.test(color) ? color : "#000000"}
							/>
							<Input
								className="font-mono"
								id="dc-color"
								onChange={(e) => setColor(e.target.value)}
								value={color}
							/>
							<Button
								aria-label="Random colour"
								onClick={() => setColor(randomHex())}
								size="icon"
								variant="outline"
							>
								<ShuffleIcon />
							</Button>
						</div>
					</Field>
					<Field className="md:col-span-2">
						<FieldLabel htmlFor="dc-title">Title *</FieldLabel>
						<Input
							id="dc-title"
							maxLength={256}
							onChange={(e) => setTitle(e.target.value)}
							value={title}
						/>
					</Field>
					<Field className="md:col-span-2">
						<FieldLabel htmlFor="dc-msg">Message *</FieldLabel>
						<Textarea
							id="dc-msg"
							maxLength={4096}
							onChange={(e) => setMessage(e.target.value)}
							rows={7}
							value={message}
						/>
						<FieldDescription>
							Discord markdown. Mentions are disabled.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="dc-url">URL</FieldLabel>
						<Input
							id="dc-url"
							onChange={(e) => setUrl(e.target.value)}
							placeholder="https://…"
							value={url}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="dc-thumb">Thumbnail</FieldLabel>
						<PictureField
							id="dc-thumb"
							onChange={setThumbnail}
							preview={false}
							type="text"
							value={thumbnail}
						/>
					</Field>
				</div>
				{unclear ? (
					<ActionNotice
						action="Post it again"
						onAction={() => post.mutate({ again: true })}
						title="The post may already be out"
					>
						{unclear}
					</ActionNotice>
				) : null}
				<div className="flex justify-end">
					<Button
						busy={post.isPending}
						disabled={!valid}
						onClick={() => post.mutate({ again: false })}
					>
						<SendIcon />
						Post
					</Button>
				</div>
			</div>
			<div className="space-y-2">
				<div className="text-muted-foreground text-xs">Preview</div>
				<div className="rounded-md bg-neutral-900 p-3 text-neutral-100">
					<div
						className="flex gap-3 rounded border-l-4 bg-neutral-800 p-3"
						style={{ borderLeftColor: HEX.test(color) ? color : undefined }}
					>
						<div className="min-w-0 flex-1 space-y-1">
							<div className="break-words font-semibold text-sm">
								{title || "Title"}
							</div>
							<div className="whitespace-pre-wrap break-words text-neutral-300 text-xs">
								{message || "Message"}
							</div>
						</div>
						{thumbnail.startsWith("https://") ? (
							// biome-ignore lint/performance/noImgElement: arbitrary remote preview, not optimisable
							// biome-ignore lint/correctness/useImageSize: preview thumbnail sized via CSS
							<img
								alt=""
								className="size-16 rounded object-cover"
								src={thumbnail}
							/>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
