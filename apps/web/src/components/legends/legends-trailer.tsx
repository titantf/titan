/**
 * The Return of the Legends trailer, right under the opening like the
 * trailer on a TF2 update page. The film lives on media.titan.tf; phones get
 * the 720p cut, wider screens the 1080p one. Nothing loads until the visitor
 * presses play (`preload="none"`), so the page stays as light as before.
 */
const TRAILER_BASE = "https://media.titan.tf/update/return-of-the-legends";

export const TRAILER = {
	/** 93.6 s, rounded the way a player shows it. */
	length: "1:34",
	poster: `${TRAILER_BASE}/trailer-v31-poster.jpg`,
	src1080: `${TRAILER_BASE}/trailer-v31-1080p.mp4`,
	src720: `${TRAILER_BASE}/trailer-v31-720p.mp4`,
} as const;

export function LegendsTrailer() {
	return (
		<section
			aria-labelledby="rotl-trailer-title"
			className="rotl-trailer"
			id="trailer"
		>
			<div className="rotl-trailer-head">
				<p className="rotl-chapter-kicker">The trailer</p>
				<h2 className="rotl-band-title" id="rotl-trailer-title">
					Titan 2 to <mark className="rotl-tag">Titan 3</mark> in{" "}
					{TRAILER.length}
				</h2>
			</div>
			<div className="rotl-trailer-frame">
				{/* biome-ignore lint/a11y/useMediaCaption: no one speaks in the trailer; every word in it is a title on screen, over music */}
				<video
					aria-labelledby="rotl-trailer-title"
					className="rotl-trailer-video"
					controls
					height={1080}
					playsInline
					poster={TRAILER.poster}
					preload="none"
					width={1920}
				>
					<source
						media="(max-width: 760px)"
						src={TRAILER.src720}
						type="video/mp4"
					/>
					<source src={TRAILER.src1080} type="video/mp4" />
				</video>
			</div>
		</section>
	);
}
