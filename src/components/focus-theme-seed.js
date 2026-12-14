import { setFocusTheme } from "../utils/focus-theme.js";
import FocusThemeEffect from "./focus-theme-effect.js";

export default function FocusThemeSeed({ timer }) {
  const running = Boolean(timer?.deadline && timer.deadline > timer.serverNow);

  // Apply the server snapshot ahead of the route markup, before hydration.
  return <>
    {running && <script dangerouslySetInnerHTML={{ __html: `(${setFocusTheme.toString()})(true,true)` }} />}
    <FocusThemeEffect running={running} />
  </>;
}
