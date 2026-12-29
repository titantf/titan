"use client";

import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	cloneElement,
	type HTMLAttributes,
	type ReactElement,
	type ReactNode,
	type SyntheticEvent,
	useRef,
	useState,
} from "react";

import { PictureUploadButton } from "@/components/core/picture-upload-button";
import { usePictureUpload } from "@/hooks/use-picture-upload";
import { mediaUploadStatusQuery } from "@/lib/media-upload";
import { pictureBox } from "@/lib/picture-hold";

import { PictureDrawer, PictureSources } from "./picture-sources";
import { AddressForm } from "./url-popover";

interface PickHandlers {
	/**
	 * Takes the chosen files at once and uploads them itself (a composer with
	 * previews). Without it the tool uploads one and gives its address.
	 */
	onFiles?: (files: File[]) => void;
	onPick: (url: string) => void;
}

/** What the picture tool offers; mounted only while it is open. */
function PictureTool({
	form,
	onPick,
	onFiles,
	phone,
}: PickHandlers & {
	/** What the picture is for; the popover itself is outside of it. */
	form: () => HTMLElement | null;
	phone: boolean;
}) {
	const upload = usePictureUpload(({ url }) => onPick(url), form);
	const link = (
		<AddressForm
			action="Add image"
			// With uploads on, the upload button comes first.
			autoFocus={!(upload.enabled || phone)}
			label="Image address"
			onPick={onPick}
			placeholder={upload.enabled ? "or a link, https://" : undefined}
			roomy={phone}
		/>
	);
	const error = upload.error ? (
		<p
			className={
				phone ? "px-3 text-destructive text-sm" : "text-destructive text-xs"
			}
			role="alert"
		>
			{upload.error}
		</p>
	) : null;
	if (phone) {
		return (
			<>
				{upload.enabled ? (
					<PictureSources
						multiple={onFiles !== undefined}
						onFiles={onFiles ?? ((files) => upload.send(files[0]))}
						pending={upload.pending}
					/>
				) : null}
				{error}
				<div className="px-3 pt-2">{link}</div>
			</>
		);
	}
	return (
		<>
			{upload.enabled ? (
				<PictureUploadButton
					autoFocus
					className="w-full"
					label={onFiles ? "Upload pictures" : "Upload a picture"}
					onFile={onFiles ? undefined : upload.send}
					onFiles={onFiles}
					pending={upload.pending}
					size="sm"
					variant="secondary"
				/>
			) : null}
			{error}
			{link}
		</>
	);
}

/**
 * The picture tool of the composers: upload one, or give its address. Where
 * uploads are not set up it asks for the address alone. On a phone it is a
 * drawer with the photo library and the camera.
 */
export function PicturePopover({
	trigger,
	children,
	onPick,
	onFiles,
	onOpenChange,
	uploadsOnly = false,
}: PickHandlers & {
	/** The toolbar button, without its icon. */
	trigger: ReactElement<HTMLAttributes<HTMLElement>>;
	/** The icon. */
	children: ReactNode;
	onOpenChange?: (open: boolean) => void;
	/** Nothing at all while uploads are off (the phone comment box). */
	uploadsOnly?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const phone = useIsMobile();
	const queryClient = useQueryClient();
	const status = useQuery({ ...mediaUploadStatusQuery, enabled: uploadsOnly });
	// Known before the popover opens, so it does not grow under the finger.
	const form = useRef<HTMLElement | null>(null);
	const warm = (event: SyntheticEvent<HTMLElement>) => {
		form.current = pictureBox(event.currentTarget);
		queryClient.prefetchQuery(mediaUploadStatusQuery);
	};
	const change = (next: boolean) => {
		setOpen(next);
		onOpenChange?.(next);
	};
	if (uploadsOnly && !status.data?.enabled) {
		return null;
	}
	const tool = (
		<PictureTool
			form={() => form.current}
			onFiles={
				onFiles &&
				((files) => {
					change(false);
					onFiles(files);
				})
			}
			onPick={(url) => {
				change(false);
				onPick(url);
			}}
			phone={phone}
		/>
	);
	if (phone) {
		return (
			<>
				{cloneElement(
					trigger,
					{
						"aria-expanded": open,
						"aria-haspopup": "dialog",
						onClick: (event) => {
							warm(event);
							change(true);
						},
						onFocus: warm,
						onPointerEnter: warm,
					},
					children
				)}
				<PictureDrawer onOpenChange={change} open={open}>
					{tool}
				</PictureDrawer>
			</>
		);
	}
	return (
		<Popover onOpenChange={change} open={open}>
			<PopoverTrigger onFocus={warm} onPointerEnter={warm} render={trigger}>
				{children}
			</PopoverTrigger>
			<PopoverContent align="start" className="w-72 gap-2 p-2">
				{tool}
			</PopoverContent>
		</Popover>
	);
}
