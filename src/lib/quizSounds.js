/* =======================================================
   HISTOPOSITORY — QUIZ SOUND EFFECTS
   ======================================================= */

const key = "histopository_quiz_sounds_v1";
const changed = "hpy:quiz-sounds";

let context;
let output;
let temporary;

/* =======================================================
   CHECK SOUND PREFERENCE

   Sound is disabled by default.
   The user's preference is stored in localStorage.
   ======================================================= */

export function soundEnabled() {
  if (temporary !== undefined) {
    return temporary;
  }

  try {
    return window.localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}

/* =======================================================
   SYNCHRONISE SOUND PREFERENCES

   Keeps sound settings updated across components
   and browser tabs.
   ======================================================= */

export function subscribeSounds(update) {
  function sync() {
    if (!soundEnabled() && output) {
      output.gain.value = 0;
    }

    update();
  }

  window.addEventListener("storage", sync);
  window.addEventListener(changed, sync);

  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(changed, sync);
  };
}

/* =======================================================
   SAVE SOUND PREFERENCE

   Falls back to temporary storage if localStorage
   is unavailable.
   ======================================================= */

export function setSoundEnabled(value) {
  try {
    window.localStorage.setItem(key, value ? "on" : "off");

    temporary = undefined;
  } catch {
    temporary = value;
  }

  window.dispatchEvent(new Event(changed));

  if (value) {
    prepareSound();
  }
}

/* =======================================================
   PREPARE AUDIO CONTEXT

   Initialises the browser's Web Audio API following
   a user interaction.

   This helps support browsers that restrict automatic
   audio playback.
   ======================================================= */

export function prepareSound() {
  if (!soundEnabled()) return;

  try {
    const Audio = window.AudioContext || window.webkitAudioContext;

    if (!Audio) return;

    if (!context || context.state === "closed") {
      context = new Audio();
    }

    if (context.state !== "running") {
      context.resume().catch(() => {});
    }
  } catch {
    // Audio is optional.
    // Quiz functionality must remain unaffected.
  }
}

/* =======================================================
   GENERATE INDIVIDUAL SOUND TONES

   Parameters:

   bus      = Audio output
   start    = When the tone begins
   from     = Starting frequency (Hz)
   to       = Ending frequency (Hz)
   seconds  = Duration of the tone
   volume   = Peak volume of the tone

   Each tone fades in and out smoothly to prevent
   harsh clicking sounds.
   ======================================================= */

function ping(bus, start, from, to, seconds, volume) {
  const wave = context.createOscillator();
  const envelope = context.createGain();

  // Set the starting pitch.

  wave.frequency.setValueAtTime(from, start);

  // Gradually transition to the ending pitch.

  wave.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.5);

  // Start at zero volume.

  envelope.gain.setValueAtTime(0, start);

  // Quickly fade in.

  envelope.gain.linearRampToValueAtTime(volume, start + 0.009);

  // Smoothly fade out.

  envelope.gain.exponentialRampToValueAtTime(0.0001, start + seconds);

  // Connect the tone to the audio output.

  wave.connect(envelope).connect(bus);

  // Clean up audio resources after playback.

  wave.onended = () => {
    wave.disconnect();
    envelope.disconnect();
  };

  // Start and stop the tone.

  wave.start(start);
  wave.stop(start + seconds + 0.01);
}

/* =======================================================
   PLAY QUIZ SOUND EFFECTS

   Available sound cues:

   correct   = Correct answer
   incorrect = Incorrect answer
   complete  = Quiz or Daily Challenge completion
   ======================================================= */

export function playSound(cue) {
  // Prevent playback when sounds are disabled,
  // audio is unavailable or the browser tab is hidden.

  if (!soundEnabled() || context?.state !== "running" || document.hidden) {
    return;
  }

  try {
    // Disconnect the previous sound to prevent overlap.

    output?.disconnect();

    output = context.createGain();
    output.connect(context.destination);

    const t = context.currentTime + 0.005;

    /* ---------------------------------------------------
       CORRECT ANSWER

       Bright, playful and rewarding.
       Three ascending tones with a subtle sparkle.

       Approximate duration: 0.66 seconds.
       --------------------------------------------------- */

    if (cue === "correct") {
      // Opening tone.

      ping(output, t, 520, 590, 0.25, 0.085);

      // Subtle harmonic.

      ping(output, t, 1040, 1180, 0.18, 0.012);

      // Second ascending tone.

      ping(output, t + 0.11, 740, 830, 0.32, 0.09);

      // Final rewarding tone.

      ping(output, t + 0.24, 980, 1080, 0.42, 0.065);

      // Soft finishing sparkle.

      ping(output, t + 0.24, 1960, 2160, 0.25, 0.008);
    } else if (cue === "incorrect") {
      /* ---------------------------------------------------
       INCORRECT ANSWER

       Warm, rounded and gently descending.
       Provides feedback without sounding discouraging.

       Approximate duration: 0.57 seconds.
       --------------------------------------------------- */
      // Opening tone.

      ping(output, t, 440, 395, 0.24, 0.07);

      // Second descending tone.

      ping(output, t + 0.14, 340, 295, 0.28, 0.065);

      // Soft final tone.

      ping(output, t + 0.27, 270, 220, 0.3, 0.055);

      // Subtle harmonic to add warmth.

      ping(output, t + 0.27, 540, 440, 0.22, 0.008);
    } else if (cue === "complete") {

    /* ---------------------------------------------------
       QUIZ COMPLETION

       Celebratory and rewarding.
       Used for both lesson quizzes and Daily Challenges.

       Approved sound — unchanged.

       Approximate duration: 1.35 seconds.
       --------------------------------------------------- */
      // Opening tone.

      ping(output, t, 523, 523, 0.36, 0.07);

      // Ascending middle tone.

      ping(output, t + 0.09, 784, 784, 0.39, 0.06);

      // Final celebratory tone.

      ping(output, t + 0.18, 1046, 1046, 0.5, 0.055);
    }
  } catch {
    // Sound effects must never interfere with
    // quiz functionality, scoring or navigation.
  }
}
