// The page render-picker-art.ts opens: it draws what the script asks for.
import { drawFootprints } from "./draw-footprints";
import { drawStyles } from "./draw-styles";
import type { PickerPage } from "./picker-page";

const page = window as unknown as PickerPage;
page.footprints = drawFootprints;
page.styles = drawStyles;
page.ready = true;
