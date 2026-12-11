// Runs in the browser for render-coin.ts: draws the coin pictures from the
// same scene the live coin uses and hands them back as WebP data URLs.
import {
	CoinStage,
	renderSpinStrip,
	renderStill,
} from "../../src/components/core/coin/coin-scene.js";

const stage = new CoinStage({ mapSize: 1024 });
const pictures: Record<string, string> = {
	"credits-96.webp": renderStill(stage, 96).toDataURL("image/webp", 0.92),
	"credits-spin-64.webp": renderSpinStrip(stage, 64, 36).toDataURL(
		"image/webp",
		0.9
	),
	"credits.webp": renderStill(stage, 512).toDataURL("image/webp", 0.9),
};
stage.dispose();
(window as unknown as { coinPictures: Record<string, string> }).coinPictures =
	pictures;
