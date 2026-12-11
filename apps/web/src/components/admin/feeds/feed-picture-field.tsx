"use client";

import { Button } from "@hype/ui/components/button";
import { ImageUpIcon } from "lucide-react";
import { useRef } from "react";

import { BotAvatar } from "@/components/social/news/bot-mark";

/**
 * The bot's picture in the feed form: upload one, take the feed's own, or
 * have none. Whatever is picked is a copy on the site's media storage.
 */
export function FeedPictureField({
	picture,
	feedPicture,
	uploading,
	onUpload,
	onChange,
}: {
	picture: string | null;
	/** The feed's own picture, known after a test that passed. */
	feedPicture: string | null;
	uploading: boolean;
	onUpload: (file: File) => void;
	onChange: (picture: string | null) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<fieldset className="space-y-2">
			<legend className="mb-2 font-medium text-sm">Picture</legend>
			<div className="flex items-center gap-3">
				<BotAvatar bot={{ picture }} size="lg" />
				<div className="flex flex-wrap gap-2">
					<Button
						disabled={uploading}
						onClick={() => input.current?.click()}
						size="sm"
						type="button"
						variant="outline"
					>
						<ImageUpIcon /> {uploading ? "Uploading…" : "Upload"}
					</Button>
					<input
						accept="image/png,image/jpeg,image/webp"
						aria-label="Upload a picture"
						className="sr-only"
						onChange={(e) => {
							const [file] = e.target.files ?? [];
							if (file) {
								onUpload(file);
							}
							e.target.value = "";
						}}
						ref={input}
						tabIndex={-1}
						type="file"
					/>
					{feedPicture && feedPicture !== picture ? (
						<Button
							onClick={() => onChange(feedPicture)}
							size="sm"
							type="button"
							variant="outline"
						>
							Use the feed's picture
						</Button>
					) : null}
					{picture ? (
						<Button
							onClick={() => onChange(null)}
							size="sm"
							type="button"
							variant="ghost"
						>
							Remove
						</Button>
					) : null}
				</div>
			</div>
			<p className="text-muted-foreground text-xs">
				PNG, JPG or WebP, square. A copy is kept on the site's media storage;
				the source's own address is never shown to players. Without a picture
				the bot shows the feed mark.
			</p>
		</fieldset>
	);
}
