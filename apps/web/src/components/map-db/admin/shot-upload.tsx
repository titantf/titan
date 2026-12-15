"use client";

import {
	MAP_SHOT_CAPTION_MAX,
	MAP_SHOT_UPLOAD_TYPES,
} from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { ImageUpIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useFileDrop } from "@/lib/use-file-drop";

import { checkUpload, uploadErrorMessage } from "./map-admin-logic";
import type { MapAdminActions } from "./use-map-admin";

/**
 * The upload slot at the end of the approved pictures. Engineering's route
 * takes the file; its refusals (size, type, too small) show here, in words.
 */
export function ShotUpload({ upload }: { upload: MapAdminActions["upload"] }) {
	const [file, setFile] = useState<File | null>(null);
	const [preview, setPreview] = useState<string | null>(null);
	const [caption, setCaption] = useState("");
	const [error, setError] = useState<string | null>(null);
	const input = useRef<HTMLInputElement>(null);
	const id = useId();

	useEffect(
		() => () => {
			if (preview) {
				URL.revokeObjectURL(preview);
			}
		},
		[preview]
	);

	const clear = () => {
		setFile(null);
		setPreview(null);
		setCaption("");
		if (input.current) {
			input.current.value = "";
		}
	};

	const pick = (next: File | undefined) => {
		if (!next) {
			return;
		}
		const problem = checkUpload(next);
		setError(problem);
		if (problem) {
			clear();
			return;
		}
		setFile(next);
		setPreview(URL.createObjectURL(next));
	};
	const dropTarget = useFileDrop<HTMLLabelElement>(pick);

	const send = () => {
		if (!file) {
			return;
		}
		setError(null);
		upload.mutate(
			{ caption, file },
			{ onError: (e) => setError(uploadErrorMessage(e)), onSuccess: clear }
		);
	};

	return (
		<li className="flex flex-col overflow-hidden rounded-lg bg-background">
			{file && preview ? (
				<>
					{/* biome-ignore lint/performance/noImgElement: local blob preview */}
					<img
						alt=""
						className="aspect-video w-full object-cover"
						height={720}
						src={preview}
						width={1280}
					/>
					<div className="flex flex-1 flex-col gap-2 p-2.5">
						<p className="truncate text-muted-foreground text-xs">
							{file.name}
						</p>
						<div className="space-y-1">
							<Label htmlFor={`${id}-caption`}>Caption, optional</Label>
							<Input
								id={`${id}-caption`}
								maxLength={MAP_SHOT_CAPTION_MAX}
								onChange={(e) => setCaption(e.target.value)}
								placeholder="Mid from the cliff"
								value={caption}
							/>
						</div>
						<div className="mt-auto flex flex-wrap gap-1.5">
							<Button disabled={upload.isPending} onClick={send} size="sm">
								{upload.isPending ? "Uploading" : "Upload"}
							</Button>
							<Button
								disabled={upload.isPending}
								onClick={() => {
									clear();
									setError(null);
								}}
								size="sm"
								variant="ghost"
							>
								Cancel
							</Button>
						</div>
					</div>
				</>
			) : (
				<label
					className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-1 bg-tint px-3 text-center transition-colors focus-within:ring-3 focus-within:ring-ring hover:bg-tint-strong"
					ref={dropTarget}
				>
					<input
						accept={MAP_SHOT_UPLOAD_TYPES.join(",")}
						className="sr-only"
						onChange={(e) => pick(e.target.files?.[0])}
						ref={input}
						type="file"
					/>
					<ImageUpIcon aria-hidden className="size-5 text-muted-foreground" />
					<span className="font-medium text-sm">Upload a picture</span>
					<span className="text-muted-foreground text-xs">
						PNG, JPEG or WebP, up to 10 MB. Shown at once.
					</span>
				</label>
			)}
			{error ? (
				<p className="px-2.5 py-2 text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
		</li>
	);
}
