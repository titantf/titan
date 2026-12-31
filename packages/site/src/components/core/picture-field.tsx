"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import {
	type ClipboardEvent,
	type ComponentProps,
	type DragEvent,
	useRef,
	useState,
} from "react";
import { PictureUploadButton } from "@/components/core/picture-upload-button";
import { usePictureUpload } from "@/hooks/use-picture-upload";
import { picturesOf } from "@/lib/media-upload";
import { pictureBox } from "@/lib/picture-hold";

const SHOWABLE_RE = /^(?:https?:\/\/|\/(?!\/))\S+$/u;

/** The chosen picture, small; a line in its place when it does not load. */
function Thumb({ src }: { src: string }) {
	const [failed, setFailed] = useState(false);
	return failed ? (
		<p className="self-center text-muted-foreground text-sm">
			This picture does not load. Check the link.
		</p>
	) : (
		// biome-ignore lint/performance/noImgElement: a player may give any picture host
		// biome-ignore lint/correctness/useImageSize: sized via CSS, its own size is not known
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (hides a broken picture), not a user interaction
		<img
			alt=""
			className="h-16 w-auto max-w-48 rounded-md bg-muted object-cover"
			onError={() => setFailed(true)}
			referrerPolicy="no-referrer"
			src={src}
		/>
	);
}

/**
 * A field that holds the address of a picture: upload one (pick, drop or
 * paste it), or give a link. The value is the address either way, so a form
 * saves it as it always did. Where uploads are not set up it is the link box
 * alone.
 */
export function PictureField({
	className,
	compact,
	onChange,
	preview = true,
	value,
	...input
}: Omit<ComponentProps<typeof Input>, "defaultValue" | "onChange" | "value"> & {
	/** A row of a list: the upload button is its icon alone. */
	compact?: boolean;
	onChange: (value: string) => void;
	/** False where the form shows the picture itself. */
	preview?: boolean;
	value: string;
}) {
	const box = useRef<HTMLDivElement>(null);
	const upload = usePictureUpload(
		({ url }) => onChange(url),
		() => pictureBox(box.current)
	);
	const [over, setOver] = useState(false);
	const shown = value.trim();

	const take = (event: ClipboardEvent | DragEvent, data: DataTransfer) => {
		if (!upload.enabled) {
			return;
		}
		// A dropped file of another kind goes along: its refusal says why.
		const [file] =
			event.type === "drop"
				? [...picturesOf(data), ...data.files]
				: picturesOf(data);
		if (file) {
			event.preventDefault();
			upload.send(file);
		}
	};
	const dragging = (event: DragEvent) => {
		if (upload.enabled && event.dataTransfer.types.includes("Files")) {
			event.preventDefault();
			setOver(true);
		}
	};

	return (
		<div className={cn("min-w-0 space-y-2", className)} ref={box}>
			<div className="flex items-center gap-2">
				<Input
					autoComplete="off"
					inputMode="url"
					placeholder="https://…"
					spellCheck={false}
					type="url"
					{...input}
					className={cn("flex-1", over && "border-ring ring-3 ring-ring")}
					onChange={(event) => {
						upload.reset();
						onChange(event.target.value);
					}}
					onDragLeave={() => setOver(false)}
					onDragOver={dragging}
					onDrop={(event) => {
						setOver(false);
						take(event, event.dataTransfer);
					}}
					onPaste={(event) => take(event, event.clipboardData)}
					readOnly={input.readOnly || upload.pending}
					value={value}
				/>
				{upload.enabled ? (
					<PictureUploadButton
						disabled={input.disabled}
						iconOnly={compact}
						label={compact ? "Upload a picture" : "Upload"}
						onFile={upload.send}
						pending={upload.pending}
					/>
				) : null}
			</div>
			{upload.error ? (
				<p className="text-destructive text-sm" role="alert">
					{upload.error}
				</p>
			) : null}
			{preview && SHOWABLE_RE.test(shown) ? (
				<div className="flex items-start gap-1">
					<Thumb key={shown} src={shown} />
					<Button
						aria-label="Remove the picture"
						busy={upload.pending}
						disabled={input.disabled}
						onClick={() => onChange("")}
						size="icon-xs"
						type="button"
						variant="ghost"
					>
						<XIcon aria-hidden />
					</Button>
				</div>
			) : null}
		</div>
	);
}
