"use client";

import type { DesignAudioView } from "@hype/contracts/workshop-designs";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { DownloadIcon, PlayIcon, SquareIcon, Trash2Icon } from "lucide-react";
import { useCallback, useMemo } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryError } from "@/components/site/query-state";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { api, parseApiResponse } from "@/lib/api-client";
import { computePeaks } from "@/lib/audio/peaks";
import { readDesignerWav } from "@/lib/audio/wav-read";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { errorMessage } from "../client";
import { useClipPlayer } from "./use-audio";
import { Waveform } from "./waveform";

const audioUrl = (id: string) => `/api/workshop/uploads/${id}/audio`;

/** The sound's bytes for a viewer who may listen (errors as `ApiError`). */
async function fetchSound(id: string) {
	const res = await fetch(audioUrl(id), { credentials: "include" });
	if (!res.ok) {
		// Not found, or no longer allowed: the API's JSON error.
		await parseApiResponse(res);
	}
	const wav = readDesignerWav(new Uint8Array(await res.arrayBuffer()));
	if (!wav) {
		throw new Error("This sound could not be read.");
	}
	return { ...wav, peaks: computePeaks(wav.samples) };
}

function Player({ audio }: { audio: DesignAudioView }) {
	const sound = useQuery({
		queryFn: () => fetchSound(audio.id),
		queryKey: ["workshop", "upload-audio", audio.id],
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const player = useClipPlayer();
	const { position } = player;
	const sampleRate = sound.data?.sampleRate ?? audio.sampleRate;
	const getPlayhead = useCallback(() => {
		const at = position();
		return at === null ? null : at * sampleRate;
	}, [position, sampleRate]);
	const view = useMemo(
		() => ({ from: 0, to: sound.data?.samples.length ?? 1 }),
		[sound.data]
	);

	if (sound.isPending) {
		return <Skeleton className="h-[132px] w-full rounded-xl" />;
	}
	if (sound.error || !sound.data) {
		return (
			<QueryError
				error={sound.error}
				onRetry={() => sound.refetch()}
				title="Couldn't load the sound"
			/>
		);
	}
	const { peaks, samples } = sound.data;
	const toggle = () =>
		player.playing ? player.stop() : player.play(samples, sampleRate, false);
	return (
		<div className="space-y-3">
			<Waveform
				getPlayhead={getPlayhead}
				label="Waveform of the sound"
				peaks={peaks}
				playing={player.playing}
				sampleRate={sampleRate}
				view={view}
			/>
			<Button onClick={toggle} type="button">
				{player.playing ? <SquareIcon /> : <PlayIcon />}
				{player.playing ? "Stop" : "Play"}
			</Button>
		</div>
	);
}

/**
 * The sound of a submission: its waveform, play and stop, its length, and
 * for the author and staff a download. Signed-out visitors are asked to
 * sign in; a sound staff removed says so.
 */
export function AudioBlock({
	audio,
	onChanged,
}: {
	audio: DesignAudioView;
	onChanged: () => void;
}) {
	const { data: me } = useMe();
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.delete(`/api/workshop/uploads/${audio.id}`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Sound removed.");
			onChanged();
		},
	});

	let body = <Player audio={audio} />;
	if (audio.removed) {
		body = (
			<p className="rounded-xl bg-tint px-3 py-4 text-sm">
				Staff removed this sound. The submission stays, without it.
			</p>
		);
	} else if (!me) {
		body = (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint px-3 py-4">
				<p className="text-sm">Sign in to listen to this sound.</p>
				<SteamSignInButton label="Sign in with Steam" size="default" />
			</div>
		);
	} else if (!audio.canListen) {
		body = (
			<p className="rounded-xl bg-tint px-3 py-4 text-sm">
				This submission is closed. Its sound can be heard by its author and by
				staff only.
			</p>
		);
	}

	return (
		<div className="space-y-3">
			{body}
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-muted-foreground text-sm tabular-nums">
					{(audio.durationMs / 1000).toFixed(2)} s, {audio.sampleRate / 1000}{" "}
					kHz, mono 16 bit WAV, {formatNumber(Math.ceil(audio.bytes / 1024))} KB
				</p>
				<div className="flex flex-wrap gap-2">
					{audio.canDownload ? (
						<a
							className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
							download
							href={`${audioUrl(audio.id)}?download=1`}
						>
							<DownloadIcon />
							Download
						</a>
					) : null}
					{audio.canRemove ? (
						<ReasonDialog
							confirmLabel="Remove the sound"
							description="The sound file is deleted for good. The submission, its votes and comments stay. The author is told, with your reason."
							destructive
							onConfirm={(reason) => remove.mutate(reason)}
							title="Remove this sound?"
							trigger={
								<Button
									disabled={remove.isPending}
									size="sm"
									type="button"
									variant="ghost"
								/>
							}
						>
							<Trash2Icon />
							Remove sound
						</ReasonDialog>
					) : null}
				</div>
			</div>
		</div>
	);
}
