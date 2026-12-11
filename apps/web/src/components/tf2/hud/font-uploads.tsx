"use client";

// Your own fonts: upload a .ttf or .otf (read with the engine's own font
// reader, so a file TF2 cannot use is refused here), see each with its
// family, and remove it with every use of it. A layout opened without its
// font files says which files to upload again.

import { TF2_HUD_LIMITS } from "@hype/contracts/tf2-hud";
import type { FontSource } from "@hype/tf-hud";
import { Button } from "@hype/ui/components/button";
import { TrashIcon, UploadIcon } from "lucide-react";
import { useRef, useState } from "react";

import { newUploadId, readFontFile } from "@/lib/tf2/hud/font-files";
import { removeFont, withFont } from "@/lib/tf2/hud/layout";
import { fontName, fontStack } from "@/lib/tf2/hud/look";

import { safeText } from "./fields";
import type { BuilderState } from "./use-builder-state";
import type { FontFiles } from "./use-font-files";

/** The layout keeps at most this many fonts, built in ones included. */
const MAX_FONTS = 8;
const NAME_MAX = 80;

type Upload = Extract<FontSource, { kind: "upload" }>;

function FontRow({
	files,
	font,
	onRemove,
}: {
	files: FontFiles;
	font: Upload;
	onRemove: () => void;
}) {
	const file = files.files.get(font.id);
	return (
		<li className="bg-card flex items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-3">
			<span className="min-w-0 flex-1">
				<span
					className="block truncate text-lg leading-tight"
					style={{ fontFamily: fontStack(font) }}
				>
					{file?.info.family ?? fontName(font)}
				</span>
				<span className="text-muted-foreground block truncate text-xs">
					{file ? font.file : `Upload ${font.file} again to use it`}
				</span>
			</span>
			<Button
				aria-label={`Remove ${fontName(font)}`}
				onClick={onRemove}
				size="icon-sm"
				title="Remove"
				variant="ghost"
			>
				<TrashIcon />
			</Button>
		</li>
	);
}

export function FontUploads({
	files,
	state,
}: {
	files: FontFiles;
	state: BuilderState;
}) {
	const { edit, layout } = state;
	const input = useRef<HTMLInputElement>(null);
	const [problem, setProblem] = useState<string>();
	const [reading, setReading] = useState(false);
	const uploads = layout.fonts.filter(
		(font): font is Upload => font.kind === "upload"
	);
	const full =
		uploads.length >= TF2_HUD_LIMITS.fonts || layout.fonts.length >= MAX_FONTS;

	async function upload(file: File) {
		setReading(true);
		try {
			const read = await readFontFile(file);
			if ("error" in read) {
				setProblem(read.error);
				return;
			}
			const id = newUploadId(layout);
			const name = safeText(file.name).slice(-NAME_MAX) || `${id}.ttf`;
			await files.add(id, { ...read, name });
			edit((current) => withFont(current, { file: name, id, kind: "upload" }));
			setProblem(undefined);
		} catch {
			setProblem(`${file.name} could not be read as a font`);
		} finally {
			setReading(false);
		}
	}

	return (
		<div className="space-y-2">
			{uploads.length > 0 ? (
				<ul className="space-y-1.5">
					{uploads.map((font) => (
						<FontRow
							files={files}
							font={font}
							key={font.id}
							onRemove={() => {
								edit((current) => removeFont(current, font.id));
								files.remove(font.id);
							}}
						/>
					))}
				</ul>
			) : null}
			<input
				accept=".ttf,.otf,font/ttf,font/otf"
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) {
						upload(file);
					}
				}}
				ref={input}
				type="file"
			/>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					disabled={full || reading}
					onClick={() => input.current?.click()}
					variant="outline"
				>
					<UploadIcon />
					{reading ? "Reading font" : "Upload a font"}
				</Button>
				<span className="text-muted-foreground text-xs">
					.ttf or .otf, up to {Math.round(TF2_HUD_LIMITS.fontBytes / 1024)} KB,{" "}
					{TF2_HUD_LIMITS.fonts} fonts
				</span>
			</div>
			{problem ? (
				<p className="text-destructive text-sm" role="alert">
					{problem}
				</p>
			) : null}
		</div>
	);
}
