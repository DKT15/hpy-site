import { useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabase";
import "../../styles/DeleteAccount.css";

const messages = {
  password: "Your current password is incorrect.",
  session: "Please sign in again before deleting your account.",
  confirmation: "Check your account and type DELETE to confirm.",
  protected: "This account requires a manual review. Please contact support.",
  verification: "We could not verify your identity. Please sign in again.",
  limit: "Too many attempts. Please wait before trying again.",
  partial:
    "Deletion could not be confirmed. Your avatar may already be removed. Check your account or contact support.",
  failed: "Account deletion failed. Please contact support.",
};
const unknown =
  "We could not confirm deletion. Check your account before trying again.";

export default function DeleteAccount({ userId, disabled }) {
  const dialog = useRef(null);
  const busy = useRef(false);
  const title = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (busy.current || disabled) return;
    const form = event.currentTarget;
    const password = form.elements.namedItem("password").value;
    const confirmation = form.elements.namedItem("confirmation").value;
    if (!password || confirmation !== "DELETE") {
      setError(messages.confirmation);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError("");
    form.reset();
    try {
      const { data, error: failure } = await supabase.functions.invoke(
        "delete-account",
        {
          body: { password, confirmation, expectedUser: userId },
        },
      );
      if (failure) {
        const result = await failure.context?.json?.();
        setError(messages[result?.code] || unknown);
        return;
      }
      if (data?.code !== "deleted") {
        setError(unknown);
        return;
      }
      try {
        await supabase.auth.signOut({ scope: "local" });
      } finally {
        window.location.replace("/");
      }
    } catch {
      setError(unknown);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="hpy-delete">
      <button
        type="button"
        className="hpy-delete-open"
        disabled={disabled || saving}
        onClick={() => {
          setError("");
          dialog.current.showModal();
        }}
      >
        Delete account
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onCancel={(e) => {
          if (busy.current) e.preventDefault();
        }}
        onClose={(e) => e.currentTarget.querySelector("form").reset()}
      >
        <form onSubmit={submit}>
          <h2 id={title}>Delete your account?</h2>
          <p>
            You will permanently lose your profile, avatar, XP, streaks,
            learning progress and reports. This cannot be undone.
          </p>
          <label>
            Current password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              disabled={saving}
            />
          </label>
          <label>
            Type DELETE to confirm
            <input
              name="confirmation"
              autoComplete="off"
              spellCheck={false}
              pattern="DELETE"
              required
              disabled={saving}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="hpy-delete-actions">
            <button
              type="button"
              disabled={saving}
              onClick={() => dialog.current.close()}
            >
              Cancel
            </button>
            <button type="submit" disabled={disabled || saving}>
              {saving ? "Deleting…" : "Permanently delete account"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
DeleteAccount.propTypes = {
  userId: PropTypes.string.isRequired,
  disabled: PropTypes.bool.isRequired,
};
