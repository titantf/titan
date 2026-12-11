"use client";

import type { DiscordChannelOption } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { SendIcon, ShuffleIcon } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorMessage } from "./shared";
import { SimpleSelect } from "./simple-select";

const HEX = /^#[0-9a-f]{6}$/iu;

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
		mutationFn: () =>
			api.post("/api/admin/discord/announce", {
				channel,
				color,
				message: message.trim(),
				thumbnail: thumbnail.trim() || undefined,
				title: title.trim(),
				url: url.trim() || undefined,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success(`Posted to ${selected?.label ?? channel}`);
			setTitle("");
			setMessage("");
			setUrl("");
			setThumbnail("");
		},
	});

	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_360px]">
			<div className="bg-card space-y-4 rounded-xl p-4">
				<div className="grid gap-4 md:grid-cols-2">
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
							<input
								aria-label="Pick colour"
								className="h-8 w-10 cursor-pointer rounded-md bg-transparent"
								onChange={(e) => setColor(e.target.value)}
								type="color"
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
						<FieldLabel htmlFor="dc-url">Url</FieldLabel>
						<Input
							id="dc-url"
							onChange={(e) => setUrl(e.target.value)}
							placeholder="https://…"
							value={url}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="dc-thumb">Thumbnail</FieldLabel>
						<Input
							id="dc-thumb"
							onChange={(e) => setThumbnail(e.target.value)}
							placeholder="https://…"
							value={thumbnail}
						/>
					</Field>
				</div>
				<div className="flex justify-end">
					<Button
						disabled={!valid || post.isPending}
						onClick={() => post.mutate()}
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
							<div className="text-sm font-semibold break-words">
								{title || "Title"}
							</div>
							<div className="text-xs break-words whitespace-pre-wrap text-neutral-300">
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
