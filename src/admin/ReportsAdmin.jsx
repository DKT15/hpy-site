import { useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";

import { supabase } from "../lib/supabase";
import AppLoading from "../components/AppLoading";
import "../../styles/ReportsAdmin.css";

const PAGE_SIZE = 20;
const STATUSES = [
  ["open", "Open"],
  ["resolved", "Resolved"],
  ["dismissed", "Dismissed"],
];

const CATEGORY_LABELS = {
  incorrect_answer: "Incorrect answer or explanation",
  unclear_question: "Unclear question",
  spelling: "Spelling or wording",
  image_issue: "Image issue",
  functionality: "Functionality",
  display: "Layout or display",
  account: "Account or sign-in",
  other: "Other",
};

const SOURCE_LABELS = {
  lesson_quiz: "Lesson quiz",
  daily_challenge: "Daily Challenge",
  profile: "Profile",
  learn: "Learn",
  topic: "Topic",
  course: "Course",
  general: "General",
};

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

const SAFE_ERRORS = new Set([
  "This report has changed or no longer exists. Reload before editing.",
  "Close the report first, or reload if it has changed.",
  "Invalid report status, note or revision.",
  "Invalid report or revision.",
]);

function adminErrorMessage(error, fallback) {
  if (error?.code === "42501") return "Admin access is required.";
  if (SAFE_ERRORS.has(error?.message)) return error.message;
  return fallback;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : DATE_FORMAT.format(date);
}

function ReportCard({
  report,
  busy,
  editing,
  reviewDisabled,
  feedbackError,
  onReview,
  onClose,
  onUpdate,
  onDelete,
}) {
  const fieldId = useId();
  const [status, setStatus] = useState(report.status);
  const [note, setNote] = useState(report.admin_note ?? "");
  const dirty = status !== report.status || note !== (report.admin_note ?? "");
  const isQuestion = report.report_type === "question";
  const canDelete = report.status !== "open" && !dirty;

  function handleSave(event) {
    event.preventDefault();
    if (!busy && editing && dirty) onUpdate(report, status, note);
  }

  function closeEditor() {
    if (dirty && !window.confirm("Discard unsaved changes to this report?"))
      return;
    setStatus(report.status);
    setNote(report.admin_note ?? "");
    onClose();
  }

  return (
    <article className="hpy-admin-report-card">
      <div className="hpy-admin-report-heading">
        <div>
          <p className="hpy-admin-report-meta">
            {isQuestion ? "Question report" : "Bug report"}
            {" · "}
            {SOURCE_LABELS[report.source] || "Unknown source"}
          </p>
          <h3>{CATEGORY_LABELS[report.category] || "Other issue"}</h3>
          <p className="hpy-admin-report-meta">
            Submitted{" "}
            <time dateTime={report.created_at}>
              {formatDate(report.created_at)}
            </time>
          </p>
        </div>
        <span className={"hpy-admin-report-status is-" + report.status}>
          {STATUSES.find(([value]) => value === report.status)?.[1] ||
            "Unknown"}
        </span>
      </div>

      {isQuestion && (
        <div className="hpy-admin-report-question">
          <strong>Reported question</strong>
          <p>{report.question_prompt || "Question text unavailable."}</p>
          {report.question_id ? (
            <p className="hpy-admin-report-id">
              Question ID: <code>{report.question_id}</code>
            </p>
          ) : (
            <p className="hpy-admin-report-meta">
              The original question has been removed.
            </p>
          )}
        </div>
      )}

      <div className="hpy-admin-report-details">
        <strong>Report details</strong>
        <p>{report.details || "No additional details provided."}</p>
      </div>

      {!editing ? (
        <div className="hpy-admin-report-actions hpy-admin-report-review">
          <button
            type="button"
            className="hpy-admin-report-secondary"
            disabled={reviewDisabled}
            onClick={() => onReview(report.id)}
          >
            Review report
          </button>
        </div>
      ) : (
        <form className="hpy-admin-report-form" onSubmit={handleSave}>
          <div>
            <label htmlFor={fieldId + "-status"}>Status</label>
            <select
              id={fieldId + "-status"}
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              disabled={busy}
            >
              {STATUSES.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={fieldId + "-note"}>Internal note (optional)</label>
            <textarea
              id={fieldId + "-note"}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={busy}
              maxLength={1000}
              rows={3}
            />
          </div>
          {feedbackError && (
            <p className="admin-message error" role="alert">
              {feedbackError}
            </p>
          )}
          <div className="hpy-admin-report-actions">
            <button
              type="submit"
              className="admin-primary-button"
              disabled={busy || !dirty}
            >
              Save changes
            </button>
            <button
              type="button"
              className="hpy-admin-report-secondary"
              disabled={busy}
              onClick={closeEditor}
            >
              Cancel
            </button>
            {report.status !== "open" && (
              <button
                type="button"
                className="hpy-admin-report-delete"
                disabled={busy || !canDelete}
                onClick={() => onDelete(report)}
              >
                Delete report
              </button>
            )}
          </div>
        </form>
      )}
    </article>
  );
}

ReportCard.propTypes = {
  report: PropTypes.shape({
    id: PropTypes.string.isRequired,
    report_type: PropTypes.oneOf(["question", "bug"]).isRequired,
    category: PropTypes.string.isRequired,
    source: PropTypes.string.isRequired,
    question_id: PropTypes.string,
    question_prompt: PropTypes.string,
    details: PropTypes.string.isRequired,
    status: PropTypes.oneOf(["open", "resolved", "dismissed"]).isRequired,
    admin_note: PropTypes.string.isRequired,
    created_at: PropTypes.string.isRequired,
    updated_at: PropTypes.string.isRequired,
  }).isRequired,
  busy: PropTypes.bool.isRequired,
  editing: PropTypes.bool.isRequired,
  reviewDisabled: PropTypes.bool.isRequired,
  feedbackError: PropTypes.string.isRequired,
  onReview: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onUpdate: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
};

export default function ReportsAdmin() {
  const [filter, setFilter] = useState({
    status: "open",
    type: "all",
    page: 0,
    revision: 0,
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const busyRef = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let movingPage = false;

    async function loadReports() {
      setLoading(true);
      setError("");
      try {
        const { data: result, error: listError } = await supabase.rpc(
          "admin_list_app_reports",
          {
            p_status: filter.status,
            p_report_type: filter.type,
            p_offset: filter.page * PAGE_SIZE,
            p_limit: PAGE_SIZE,
          },
        );
        if (listError) throw listError;
        if (!result || !Array.isArray(result.reports) || !result.counts) {
          throw new Error("Invalid report list");
        }
        if (!active) return;

        // A concurrent update or delete may have removed the last item on a page.
        const maxPage = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1);
        if (filter.page > maxPage) {
          movingPage = true;
          setFilter((current) => ({ ...current, page: maxPage }));
          return;
        }
        setData(result);
      } catch (loadError) {
        if (!active) return;
        setData(null);
        setError(
          adminErrorMessage(
            loadError,
            "Could not load reports. Please try again.",
          ),
        );
      } finally {
        if (active && !movingPage) setLoading(false);
      }
    }

    loadReports();
    return () => {
      active = false;
    };
  }, [filter]);

  function changeFilter(changes) {
    if (busyRef.current || activeId) return;
    setMessage("");
    setError("");
    setLoading(true);
    setFilter((current) => ({
      ...current,
      ...changes,
      revision: current.revision + 1,
    }));
  }

  async function mutateReport(report, changes) {
    if (busyRef.current || loading) return;
    const deleting = changes === null;

    if (deleting) {
      if (report.status === "open") return;
      if (
        !window.confirm(
          "Permanently delete this closed report? This cannot be undone. Questions and learner progress will not be deleted.",
        )
      )
        return;
    }

    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const baseArgs = {
        p_report_id: report.id,
        // Keep the exact timestamp string from PostgreSQL (including microseconds).
        p_expected_updated_at: report.updated_at,
      };
      const { data: result, error: mutationError } = await supabase.rpc(
        deleting ? "admin_delete_app_report" : "admin_update_app_report",
        deleting
          ? baseArgs
          : {
              ...baseArgs,
              p_status: changes.status,
              p_admin_note: changes.note.trim(),
            },
      );
      if (mutationError) throw mutationError;
      if (!result?.id) throw new Error("Missing report result");
      if (!mounted.current) return;

      setActiveId(null);
      setMessage(deleting ? "Report deleted." : "Report updated.");
      setLoading(true);
      setFilter((current) => ({ ...current, revision: current.revision + 1 }));
    } catch (mutationError) {
      if (mounted.current) {
        setError(
          adminErrorMessage(
            mutationError,
            "Could not save the change. Please try again.",
          ),
        );
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function reviewReport(id) {
    setError("");
    setMessage("");
    setActiveId(id);
  }

  function closeReport() {
    setError("");
    setActiveId(null);
  }

  function updateReport(report, status, note) {
    return mutateReport(report, { status, note });
  }

  function deleteReport(report) {
    return mutateReport(report, null);
  }

  if (loading && !data) {
    return <AppLoading message="Loading learner reports..." />;
  }

  const counts = data?.counts ?? {};
  const reports = data?.reports ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const disabled = busy || loading;
  const navigationDisabled = disabled || Boolean(activeId);

  return (
    <div className="hpy-admin-reports">
      <section className="admin-hero">
        <div>
          <p className="admin-kicker">LEARNER FEEDBACK</p>
          <h1>Reports</h1>
          <p>Review question issues and bugs reported by learners.</p>
        </div>
      </section>

      <section className="admin-section" aria-busy={disabled}>
        <div className="admin-section-heading">
          <h2>Reports inbox</h2>
          <button
            type="button"
            className="admin-primary-button"
            disabled={navigationDisabled}
            onClick={() => changeFilter({})}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>

        <div className="hpy-admin-report-filters">
          <div>
            <label htmlFor="report-type">Report type</label>
            <select
              id="report-type"
              value={filter.type}
              onChange={(event) =>
                changeFilter({ type: event.target.value, page: 0 })
              }
              disabled={navigationDisabled}
            >
              <option value="all">All types</option>
              <option value="question">Questions</option>
              <option value="bug">Bugs</option>
            </select>
          </div>
          <div>
            <label htmlFor="report-status">Status</label>
            <select
              id="report-status"
              value={filter.status}
              onChange={(event) =>
                changeFilter({ status: event.target.value, page: 0 })
              }
              disabled={navigationDisabled}
            >
              <option value="all">All statuses</option>
              {STATUSES.map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {data && (
          <div className="hpy-admin-report-counts">
            {STATUSES.map(([value, title]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter.status === value}
                disabled={navigationDisabled}
                onClick={() => changeFilter({ status: value, page: 0 })}
              >
                <strong>{counts[value] ?? 0}</strong>
                <span>{title}</span>
              </button>
            ))}
          </div>
        )}

        {message && (
          <p className="admin-message success" role="status">
            {message}
          </p>
        )}
        {error && !activeId && (
          <p className="admin-message error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <p role="status" className="hpy-admin-report-meta">
            Saving change...
          </p>
        )}

        {data &&
          (loading ? (
            <p role="status">Loading reports...</p>
          ) : reports.length === 0 ? (
            <div className="hpy-admin-report-empty">
              <h3>No reports found</h3>
              <p>There are no reports matching these filters.</p>
            </div>
          ) : (
            <>
              <p className="hpy-admin-report-meta">
                Showing {filter.page * PAGE_SIZE + 1}–
                {filter.page * PAGE_SIZE + reports.length} of {total} reports
              </p>
              <div className="hpy-admin-report-list">
                {reports.map((report) => (
                  <ReportCard
                    key={
                      report.id +
                      ":" +
                      report.updated_at +
                      ":" +
                      filter.revision
                    }
                    report={report}
                    busy={disabled}
                    editing={activeId === report.id}
                    reviewDisabled={navigationDisabled}
                    feedbackError={activeId === report.id ? error : ""}
                    onReview={reviewReport}
                    onClose={closeReport}
                    onUpdate={updateReport}
                    onDelete={deleteReport}
                  />
                ))}
              </div>

              {pages > 1 && (
                <div className="hpy-admin-report-pagination">
                  <button
                    type="button"
                    className="hpy-admin-report-secondary"
                    disabled={navigationDisabled || filter.page === 0}
                    onClick={() => changeFilter({ page: filter.page - 1 })}
                  >
                    Previous
                  </button>
                  <span>
                    Page {filter.page + 1} of {pages}
                  </span>
                  <button
                    type="button"
                    className="hpy-admin-report-secondary"
                    disabled={navigationDisabled || filter.page + 1 >= pages}
                    onClick={() => changeFilter({ page: filter.page + 1 })}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          ))}
      </section>
    </div>
  );
}
