import { cn } from "@hype/ui/lib/utils";

import { isQrMatrix, QR_QUIET_ZONE, qrPath } from "./qr";
import type { QrMatrix } from "./types";

/**
 * The QR code the server sent as modules. Always black on white, in every
 * theme, with the quiet zone a scanner needs. Bad data draws a plain note
 * that points to the setup key instead of a broken picture.
 */
export function QrCode({
	matrix,
	label,
	className,
}: {
	matrix: QrMatrix;
	/** What the code is for, read by screen readers. */
	label: string;
	className?: string;
}) {
	if (!isQrMatrix(matrix)) {
		return (
			<p
				className={cn(
					"bg-tint text-muted-foreground flex aspect-square items-center rounded-xl p-4 text-center text-sm",
					className
				)}
			>
				The QR code could not be drawn. Type the setup key into the app instead.
			</p>
		);
	}
	const side = matrix.size + QR_QUIET_ZONE * 2;
	return (
		<svg
			aria-label={label}
			className={cn("aspect-square rounded-xl", className)}
			role="img"
			shapeRendering="crispEdges"
			viewBox={`0 0 ${side} ${side}`}
			xmlns="http://www.w3.org/2000/svg"
		>
			<rect fill="#fff" height={side} width={side} />
			<path
				d={qrPath(matrix)}
				fill="#000"
				transform={`translate(${QR_QUIET_ZONE} ${QR_QUIET_ZONE})`}
			/>
		</svg>
	);
}
