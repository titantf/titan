/**
 * The Red Packet (#187): a red envelope with its flap folded down and a gold
 * coin with a square hole as the seal. The item picture is the same envelope
 * as a 3D model (scripts/item-art/red-packet-scene.js).
 */
export function RedPacketArt({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			focusable="false"
			viewBox="0 0 120 160"
		>
			<rect fill="#c8102e" height="148" rx="12" width="108" x="6" y="6" />
			<path
				d="M6 18a12 12 0 0 1 12-12h84a12 12 0 0 1 12 12v30L60 82 6 48z"
				fill="#a50d26"
			/>
			<rect
				fill="none"
				height="46"
				opacity="0.6"
				rx="6"
				stroke="#f2c14e"
				strokeWidth="2"
				width="92"
				x="14"
				y="100"
			/>
			<path
				d="M34 118h52M42 130h36"
				opacity="0.85"
				stroke="#f2c14e"
				strokeLinecap="round"
				strokeWidth="3"
			/>
			<circle
				cx="60"
				cy="80"
				fill="#f2c14e"
				r="20"
				stroke="#c99a2e"
				strokeWidth="3"
			/>
			<rect fill="#a50d26" height="14" rx="1.5" width="14" x="53" y="73" />
		</svg>
	);
}
