/**
 * Wire types of the Item Designer: the `designer` part of a submission, the
 * sound upload and what the submission page gets back
 * (`WorkshopDetail.design`). Types only.
 */
import type { DesignerKindId } from "./workshop-designer-kinds";

/** `designer` part of `POST /api/workshop/submissions`. */
export interface DesignInput {
	/** The one colour of a Name Tag, a Chat Dye or a text kind. */
	color?: string;
	dyeBlu?: string;
	dyeRed?: string;
	kind: DesignerKindId;
	tagAfterName?: boolean;
	/**
	 * Name Tag: the text with `#rrggbb` codes, without the `*`. Text kinds
	 * (Hud Title, Join Message…): their one line of plain text.
	 */
	tagText?: string;
	/** Sound kinds: the id `POST /uploads/audio` returned. */
	uploadId?: string;
}

/** `POST /api/workshop/uploads/audio` → 201 (200 when the same file was already uploaded). */
export interface WorkshopUploadResult {
	bytes: number;
	durationMs: number;
	id: string;
	kind: DesignerKindId;
	sampleRate: number;
	sha256: string;
}

/** The sound of a submission as the viewer may use it. */
export interface DesignAudioView {
	bytes: number;
	/** Staff and the author may save the file. */
	canDownload: boolean;
	/** False for signed-out visitors and, on a closed submission, for other players. */
	canListen: boolean;
	/** Staff may remove the sound (the submission stays). */
	canRemove: boolean;
	durationMs: number;
	id: string;
	/** Staff removed the sound. */
	removed: boolean;
	sampleRate: number;
}

/** `WorkshopDetail.design`: what was made in the Item Designer. */
export interface WorkshopDesignView {
	audio: DesignAudioView | null;
	color: string;
	dyeBlu: string;
	dyeRed: string;
	kind: DesignerKindId;
	soundName: string;
	tagAfterName: boolean;
	/** A Name Tag's text (with colour codes) or a text kind's line. */
	tagText: string;
}

/** `DELETE /api/workshop/uploads/:id` (staff). */
export interface RemoveUploadResult {
	removed: true;
}
