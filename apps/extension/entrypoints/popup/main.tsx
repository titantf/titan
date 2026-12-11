import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./app.tsx";
import { PopupErrorBoundary, reportPopupError } from "./error-boundary.tsx";
import "./style.css";

// Errors outside React rendering (event handlers, async work).
window.addEventListener("error", (event) => reportPopupError(event.error));
window.addEventListener("unhandledrejection", (event) =>
	reportPopupError(event.reason)
);

const root = document.querySelector<HTMLElement>("#root");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<PopupErrorBoundary>
				<App />
			</PopupErrorBoundary>
		</StrictMode>
	);
}
