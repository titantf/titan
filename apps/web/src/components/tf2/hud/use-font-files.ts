"use client";

// The layout's uploaded font files in this visit: the ones this browser
// kept, and new uploads. Each is drawn on the board through FontFace and
// sent with the download.

import type { FontSource, HudLayout } from "@hype/tf-hud";
import { useCallback, useEffect, useState } from "react";

import type { FontUpload } from "@/lib/tf2/hud/api";
import type { FontFile } from "@/lib/tf2/hud/font-files";
import {
	dropFontFile,
	keepFontFile,
	keptFontFiles,
} from "@/lib/tf2/hud/font-files";
import { uploadFamily } from "@/lib/tf2/hud/look";

async function showFace(id: string, bytes: Uint8Array<ArrayBuffer>) {
	const face = new FontFace(uploadFamily(id), bytes);
	await face.load();
	document.fonts.add(face);
}

export interface FontFiles {
	add: (id: string, file: FontFile) => Promise<void>;
	files: ReadonlyMap<string, FontFile>;
	/** Upload fonts of the layout whose file this browser does not have. */
	missing: (layout: HudLayout) => FontSource[];
	remove: (id: string) => void;
	uploads: (layout: HudLayout) => FontUpload[];
}

export function useFontFiles(): FontFiles {
	const [files, setFiles] = useState<ReadonlyMap<string, FontFile>>(
		() => new Map()
	);

	useEffect(() => {
		let live = true;
		keptFontFiles().then(async (kept) => {
			await Promise.all(
				[...kept].map(([id, file]) => showFace(id, file.bytes))
			);
			if (live && kept.size > 0) {
				setFiles((current) => new Map([...kept, ...current]));
			}
		});
		return () => {
			live = false;
		};
	}, []);

	const add = useCallback(async (id: string, file: FontFile) => {
		await showFace(id, file.bytes);
		await keepFontFile(id, file);
		setFiles((current) => new Map(current).set(id, file));
	}, []);

	const remove = useCallback((id: string) => {
		dropFontFile(id);
		setFiles((current) => {
			const next = new Map(current);
			next.delete(id);
			return next;
		});
	}, []);

	const missing = useCallback(
		(layout: HudLayout) =>
			layout.fonts.filter(
				(font) => font.kind === "upload" && !files.has(font.id)
			),
		[files]
	);

	const uploads = useCallback(
		(layout: HudLayout) =>
			layout.fonts.flatMap((font) => {
				const file = font.kind === "upload" ? files.get(font.id) : undefined;
				return file
					? [{ file: new Blob([file.bytes]), id: font.id, name: file.name }]
					: [];
			}),
		[files]
	);

	return { add, files, missing, remove, uploads };
}
