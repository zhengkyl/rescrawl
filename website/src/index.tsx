import { render } from "preact";
import { Workspace } from "./components/Workspace";
import { StrokeProvider } from "./strokeStore";
import "./style.css";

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
