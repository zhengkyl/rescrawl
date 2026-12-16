import { render } from "preact";
// first, so the components' styles win
import "./style.css";
import { Workspace } from "./components/Workspace";
import { StrokeProvider } from "./strokeStore";

// Safari ignores touch-action for pinch zoom
document.addEventListener("gesturestart", (e) => e.preventDefault());

// iOS Safari needs a touch listener for :active
document.addEventListener("touchstart", () => {}, { passive: true });

render(
  <StrokeProvider>
    <Workspace />
  </StrokeProvider>,
  document.getElementById("app")!,
);
