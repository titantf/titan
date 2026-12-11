// Drawing the QR code the server sends as modules, and reading the setup key
// out of the `otpauth://` address. No QR encoder lives in the web app.
import type { QrMatrix } from "./types";

/** Light modules around the code that a scanner needs (QR standard: 4). */
export const QR_QUIET_ZONE = 4;

const ROW = /^[01]+$/u;
const BASE32 = /^[A-Z2-7]+$/u;

/** The matrix is square and holds only "0" and "1". */
export function isQrMatrix(matrix: QrMatrix | null | undefined): boolean {
	if (!matrix || matrix.size < 21 || matrix.rows.length !== matrix.size) {
		return false;
	}
	return matrix.rows.every(
		(row) => row.length === matrix.size && ROW.test(row)
	);
}

/**
 * The dark modules as one SVG path, in module units from (0, 0): each run of
 * dark modules in a row is one rectangle, so the path stays short and the
 * modules have no hairline gaps between them.
 */
export function qrPath(matrix: QrMatrix): string {
	const parts: string[] = [];
	matrix.rows.forEach((row, y) => {
		let x = 0;
		while (x < row.length) {
			if (row[x] !== "1") {
				x += 1;
				continue;
			}
			let end = x;
			while (end < row.length && row[end] === "1") {
				end += 1;
			}
			parts.push(`M${x} ${y}h${end - x}v1h-${end - x}z`);
			x = end;
		}
	});
	return parts.join("");
}

/**
 * The setup key (base32 secret) of an `otpauth://totp/…?secret=…` address,
 * in capitals, or null when the address has none.
 */
export function setupKeyFromUri(totpURI: string): string | null {
	const query = totpURI.split("?")[1] ?? "";
	const secret = new URLSearchParams(query).get("secret")?.toUpperCase() ?? "";
	return BASE32.test(secret) ? secret : null;
}

/** The key in groups of four, the way authenticator apps show it. */
export function groupSetupKey(key: string, group = 4): string[] {
	const groups: string[] = [];
	for (let i = 0; i < key.length; i += group) {
		groups.push(key.slice(i, i + group));
	}
	return groups;
}
