import { useId, useRef, useState } from "react";
import PropTypes from "prop-types";

import { supabase } from "../lib/supabase";
import "../../styles/ReportIssue.css";

const QUESTION_REASONS = [
  ["incorrect_answer", "Incorrect answer or explanation"],
  ["unclear_question", "Unclear question"],
  ["spelling", "Spelling or wording"],
  ["image_issue", "Problem with an image"],
  ["other", "Other"],
];

const BUG_REASONS = [
  ["functionality", "Something is not working"],
  ["display", "Layout or display issue"],
  ["account", "Account or sign-in issue"],
  ["other", "Other"],
];

const SAFE_ERRORS = new Set([
  "Please use no more than 1,000 characters.",
  "Please describe the issue in at least 10 characters.",
  "This question is no longer available for reporting.",
  "You have reached the report limit. Please try again later.",
]);

function getReportError(error) {
  if (
    error?.code === "42501" ||
    error?.message === "Sign in to submit a report."
  ) {
    return "Please sign in again before reporting an issue.";
  }
  if (SAFE_ERRORS.has(error?.message)) return error.message;
  return "Your report could not be sent. Please try again.";
}

export default function ReportIssue({ reportType, source, questionId = null }) {
  const panelId = useId();
  const busyRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [access, setAccess] = useState("checking");
  const [category, setCategory] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isQuestion = reportType === "question";
  const label = isQuestion ? "Report a question" : "Report a bug";
  const reasons = isQuestion ? QUESTION_REASONS : BUG_REASONS;
  const detailsRequired = !isQuestion || category === "other";

  async function checkAccess() {
    setAccess("checking");
    setError("");
    try {
      // For display only. The database RPC independently enforces authentication.
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      setAccess(data?.session?.user ? "signed_in" : "guest");
    } catch {
      setAccess("error");
    }
  }

  async function toggleReport() {
    if (busyRef.current) return;
    if (open) {
      setOpen(false);
      return;
    }

    setOpen(true);
    setCategory("");
    setDetails("");
    setSuccess("");
    await checkAccess();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busyRef.current || access !== "signed_in" || success) return;

    const trimmed = details.trim();
    if (!reasons.some(([value]) => value === category)) {
      setError("Please choose a reason.");
      return;
    }
    if (detailsRequired && trimmed.length < 10) {
      setError("Please describe the issue in at least 10 characters.");
      return;
    }
    if (trimmed.length > 1000) {
      setError("Please use no more than 1,000 characters.");
      return;
    }

    busyRef.current = true;
    setSending(true);
    setError("");
    try {
      const { data, error: reportError } = await supabase.rpc(
        "submit_app_report",
        {
          p_report_type: reportType,
          p_category: category,
          p_source: source,
          p_details: trimmed,
          p_question_id: isQuestion ? questionId : null,
        },
      );
      if (reportError) throw reportError;
      if (!data?.id) throw new Error("Missing report result");

      setSuccess(
        data.already_reported
          ? "You have already reported this issue. Thank you!"
          : "Report sent. Thank you for helping improve Histopository.",
      );
      setCategory("");
      setDetails("");
    } catch (submitError) {
      setError(getReportError(submitError));
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  }

  return (
    <div className="hpy-report">
      <button
        type="button"
        className="hpy-report-toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggleReport}
        disabled={sending || (open && access === "checking")}
      >
        {open ? "Close report" : label}
      </button>

      {open && (
        <div className="hpy-report-panel" id={panelId}>
          <h3>{label}</h3>

          {access === "checking" && <p role="status">Checking sign-in...</p>}
          {access === "guest" && (
            <p>
              Sign in to submit a report.{" "}
              {isQuestion &&
                "You can still finish your quiz without an account."}
            </p>
          )}
          {access === "error" && (
            <>
              <p role="alert">Could not check your sign-in status.</p>
              <button
                type="button"
                className="hpy-report-secondary"
                onClick={checkAccess}
              >
                Try again
              </button>
            </>
          )}

          {access === "signed_in" &&
            (success ? (
              <p className="hpy-report-success" role="status">
                {success}
              </p>
            ) : (
              <form className="hpy-report-form" onSubmit={handleSubmit}>
                <label htmlFor={panelId + "-reason"}>Reason</label>
                <select
                  id={panelId + "-reason"}
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  required
                  disabled={sending}
                >
                  <option value="">Choose a reason</option>
                  {reasons.map(([value, title]) => (
                    <option key={value} value={value}>
                      {title}
                    </option>
                  ))}
                </select>

                <label htmlFor={panelId + "-details"}>
                  {detailsRequired
                    ? "What happened?"
                    : "Additional details (optional)"}
                </label>
                <textarea
                  id={panelId + "-details"}
                  value={details}
                  onChange={(event) => setDetails(event.target.value)}
                  maxLength={1000}
                  minLength={detailsRequired ? 10 : undefined}
                  required={detailsRequired}
                  disabled={sending}
                  rows={3}
                  aria-describedby={panelId + "-hint"}
                />
                <p id={panelId + "-hint"} className="hpy-report-hint">
                  {detailsRequired ? "At least 10 characters. " : ""}
                  Do not include passwords or other personal information.{" "}
                  {details.length}/1000
                </p>

                {error && (
                  <p className="hpy-report-error" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="hpy-report-submit"
                  disabled={sending || !category}
                >
                  {sending ? "Sending..." : "Send report"}
                </button>
              </form>
            ))}
        </div>
      )}
    </div>
  );
}

ReportIssue.propTypes = {
  reportType: PropTypes.oneOf(["question", "bug"]).isRequired,
  source: PropTypes.oneOf([
    "lesson_quiz",
    "daily_challenge",
    "profile",
    "learn",
    "topic",
    "course",
    "general",
  ]).isRequired,
  questionId: PropTypes.string,
};
