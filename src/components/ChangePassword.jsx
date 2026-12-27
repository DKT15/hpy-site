import { useId, useRef, useState } from "react";
import PropTypes from "prop-types";

import { supabase } from "../lib/supabase";
import "../../styles/AccountSecurity.css";

const MIN_PASSWORD_LENGTH = 8;

function passwordErrorMessage(error) {
  switch (error?.code) {
    case "current_password_invalid":
    case "current_password_mismatch":
    case "invalid_credentials":
      return "Your current password is incorrect.";
    case "current_password_required":
      return "Enter your current password.";
    case "same_password":
      return "Choose a different new password.";
    case "weak_password":
      return "Your new password does not meet the password requirements. Try a stronger password.";
    case "reauthentication_needed":
      return "For security, log out and log in again before changing your password.";
    case "session_not_found":
    case "session_expired":
    case "refresh_token_not_found":
    case "bad_jwt":
    case "user_not_found":
      return "Your session is no longer valid. Log in again.";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "Too many requests. Please wait before trying again.";
    default:
      return "Could not confirm the password change. If the problem continues, use the forgotten-password option.";
  }
}

export default function ChangePassword({ userId }) {
  const formId = useId();
  const busyRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function clearFields() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
  }

  function toggleForm() {
    if (busyRef.current) return;
    clearFields();
    setError("");
    setMessage("");
    setOpen((previous) => !previous);
  }

  async function handleChangePassword(event) {
    event.preventDefault();
    if (busyRef.current) return;

    setMessage("");
    setError("");

    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError("Your new password must contain at least 8 characters.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a different new password.");
      return;
    }
    if (newPassword !== confirmation) {
      setError("The new passwords do not match.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    try {
      // Verify that the active session still matches the profile being viewed.
      const { data: userData, error: userError } =
        await supabase.auth.getUser();
      if (userError || userData?.user?.id !== userId) {
        setError(
          "Your sign-in has changed. Log in again before changing your password.",
        );
        setCurrentPassword("");
        return;
      }

      // The Supabase Email provider MUST have "Require current password
      // when updating" enabled. It performs the actual password check.
      // Do not use an admin client, custom password storage or sign-in side effects.
      const { error: updateError } = await supabase.auth.updateUser({
        current_password: currentPassword,
        password: newPassword,
      });

      if (updateError) {
        setError(passwordErrorMessage(updateError));
        setCurrentPassword("");
        return;
      }

      clearFields();
      setOpen(false);
      setMessage("Your password has been updated.");
    } catch {
      setCurrentPassword("");
      setError(
        "Could not confirm the password change. Please check your connection before trying again.",
      );
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="hpy-change-password">
      <button
        type="button"
        className="profile-secondary-button hpy-password-toggle"
        onClick={toggleForm}
        disabled={saving}
        aria-expanded={open}
        aria-controls={open ? formId : undefined}
      >
        {open ? "Cancel password change" : "Change password"}
      </button>

      {message && (
        <p role="status" className="hpy-password-success">
          {message}
        </p>
      )}

      {open && (
        <form
          id={formId}
          className="hpy-password-form"
          onSubmit={handleChangePassword}
        >
          <label htmlFor={formId + "-current"}>Current password</label>
          <input
            id={formId + "-current"}
            name="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            disabled={saving}
          />

          <label htmlFor={formId + "-new"}>New password</label>
          <input
            id={formId + "-new"}
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            minLength={MIN_PASSWORD_LENGTH}
            required
            disabled={saving}
            aria-describedby={formId + "-hint"}
          />
          <p className="hpy-password-hint" id={formId + "-hint"}>
            Use at least 8 characters and a password you have not used
            elsewhere.
          </p>

          <label htmlFor={formId + "-confirm"}>Confirm new password</label>
          <input
            id={formId + "-confirm"}
            name="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            minLength={MIN_PASSWORD_LENGTH}
            required
            disabled={saving}
          />

          {error && (
            <p role="alert" className="hpy-password-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="profile-primary-button"
            disabled={saving}
          >
            {saving ? "Updating password..." : "Update password"}
          </button>
        </form>
      )}
    </div>
  );
}

ChangePassword.propTypes = {
  userId: PropTypes.string.isRequired,
};
