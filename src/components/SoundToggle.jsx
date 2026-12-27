import { useSyncExternalStore } from "react";
import {
  soundEnabled,
  setSoundEnabled,
  subscribeSounds,
} from "../lib/quizSounds";
import "../../styles/QuizSounds.css";

export default function SoundToggle() {
  const enabled = useSyncExternalStore(
    subscribeSounds,
    soundEnabled,
    () => false,
  );
  return (
    <div className="hpy-sound-row">
      <button
        type="button"
        className="hpy-sound-switch"
        role="switch"
        aria-label="Quiz sounds"
        aria-checked={enabled}
        onClick={() => setSoundEnabled(!enabled)}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 9h4l5-4v14l-5-4H3Z" />
          <path
            d={enabled ? "M16 9q3 3 0 6M19 6q6 6 0 12" : "m16 10 5 5m0-5-5 5"}
          />
        </svg>
        Quiz sounds
        <span>{enabled ? "On" : "Off"}</span>
      </button>
    </div>
  );
}
