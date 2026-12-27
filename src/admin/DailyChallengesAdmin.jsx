import { Fragment, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";

import { supabase } from "../lib/supabase";
import AppLoading from "../components/AppLoading";
import DailyChallengeScheduler from "./DailyChallengeScheduler";
import "../../styles/DailyChallengesAdmin.css";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAST_DAYS = 7;
const DEFAULT_FUTURE_DAYS = 7;
const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function utcDate(offset = 0, now = new Date()) {
  const date = new Date(now.getTime());
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function defaultRange() {
  const now = new Date();
  return {
    start: utcDate(-DEFAULT_PAST_DAYS, now),
    end: utcDate(DEFAULT_FUTURE_DAYS, now),
  };
}

function validateRange(range) {
  const start = Date.parse(range.start + "T00:00:00Z");
  const end = Date.parse(range.end + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    return "Choose a valid start and end date.";
  }
  if (end - start > 61 * DAY_MS) {
    return "Choose a date range of at most 62 days.";
  }
  return "";
}

function formatDate(value) {
  return DATE_FORMATTER.format(new Date(value + "T00:00:00Z"));
}

function statusLabel(day, today) {
  if (!day.id) {
    return day.challenge_date <= today ? "Missing" : "Not generated";
  }
  const labels = {
    published: "Published",
    draft: "Draft",
    archived: "Archived",
  };
  return labels[day.status] ?? day.status ?? "Unknown";
}

function questionTypeLabel(type) {
  if (type === "multiple_choice") return "Multiple choice";
  if (type === "true_false") return "True / false";
  return type.replaceAll("_", " ");
}

function ChallengePreview({ result, onRetry }) {
  if (!result) {
    return (
      <p role="status" className="admin-daily-muted">
        Loading challenge preview…
      </p>
    );
  }

  if (result.error) {
    return (
      <div>
        <p role="alert" className="admin-message error">
          {result.error}
        </p>
        <button
          type="button"
          className="admin-secondary-action"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    );
  }

  const challenge = result.data;
  return (
    <div className="admin-daily-preview">
      <h3>{challenge.title}</h3>
      <p className="admin-daily-muted">
        {formatDate(challenge.challenge_date)} · {challenge.xp_reward} XP
        maximum
        {" · "}
        {challenge.attempt_count} completions
      </p>
      {challenge.questions.length === 0 ? (
        <p>No questions are assigned to this challenge.</p>
      ) : (
        <ol className="admin-daily-question-list">
          {challenge.questions.map((question, index) => (
            <li className="admin-daily-question" key={question.id}>
              <h4>
                {index + 1}. {question.prompt}
              </h4>
              <div className="admin-daily-question-meta">
                <span>{questionTypeLabel(question.question_type)}</span>
                <span className={"admin-status-badge " + question.status}>
                  {question.status}
                </span>
                {!question.daily_eligible && (
                  <span>Not eligible for new challenges</span>
                )}
              </div>
              {question.image_url && (
                <img
                  className="admin-daily-question-image"
                  src={question.image_url}
                  alt="Question image"
                  loading="lazy"
                />
              )}
              {question.answer_options.length ? (
                <ul className="admin-daily-answers">
                  {question.answer_options.map((option) => (
                    <li
                      key={option.id}
                      className={option.is_correct ? "is-correct" : ""}
                    >
                      <span>{option.answer_text}</span>
                      {option.is_correct && <strong>Correct answer</strong>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="admin-message error">No saved answer options.</p>
              )}
              {question.explanation && (
                <p className="admin-daily-explanation">
                  <strong>Explanation: </strong>
                  {question.explanation}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

ChallengePreview.propTypes = {
  result: PropTypes.shape({
    error: PropTypes.string.isRequired,
    data: PropTypes.shape({
      id: PropTypes.string.isRequired,
      title: PropTypes.string.isRequired,
      challenge_date: PropTypes.string.isRequired,
      status: PropTypes.string.isRequired,
      xp_reward: PropTypes.number.isRequired,
      attempt_count: PropTypes.number.isRequired,
      questions: PropTypes.arrayOf(
        PropTypes.shape({
          id: PropTypes.string.isRequired,
          prompt: PropTypes.string.isRequired,
          question_type: PropTypes.string.isRequired,
          status: PropTypes.string.isRequired,
          daily_eligible: PropTypes.bool.isRequired,
          image_url: PropTypes.string,
          explanation: PropTypes.string,
          sort_order: PropTypes.number,
          answer_options: PropTypes.arrayOf(
            PropTypes.shape({
              id: PropTypes.string.isRequired,
              answer_text: PropTypes.string.isRequired,
              is_correct: PropTypes.bool.isRequired,
            }).isRequired,
          ).isRequired,
        }).isRequired,
      ).isRequired,
    }),
  }),
  onRetry: PropTypes.func.isRequired,
};

function ChallengeTable({
  days,
  today,
  heading,
  emptyMessage,
  previewRequest,
  previewResult,
  onPreview,
  onRetryPreview,
}) {
  return (
    <div className="admin-daily-date-list">
      <h3>{heading}</h3>
      {!days.length ? (
        <p className="admin-daily-muted">{emptyMessage}</p>
      ) : (
        <div
          className="admin-daily-table-scroll"
          role="region"
          aria-label={heading}
          tabIndex={0}
        >
          <table className="admin-daily-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Status</th>
                <th scope="col">Questions</th>
                <th scope="col">XP</th>
                <th scope="col">Completions</th>
                <th scope="col">Preview</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const expanded = !!day.id && previewRequest?.id === day.id;
                const needsReview =
                  !!day.id &&
                  (day.assigned_questions !== 5 ||
                    day.published_questions !== day.assigned_questions);
                const previewId = day.id
                  ? `daily-preview-${day.id}`
                  : undefined;
                const stateClass = day.id
                  ? day.status
                  : day.challenge_date <= today
                    ? "missing"
                    : "not-generated";
                return (
                  <Fragment key={day.id ?? day.challenge_date}>
                    <tr>
                      <th scope="row">
                        <span>{formatDate(day.challenge_date)}</span>
                        {today === day.challenge_date && (
                          <small className="admin-daily-muted">
                            Today (UTC)
                          </small>
                        )}
                      </th>
                      <td>
                        <span className={"admin-status-badge " + stateClass}>
                          {statusLabel(day, today)}
                        </span>
                      </td>
                      <td>
                        {day.id
                          ? `${day.published_questions}/${day.assigned_questions}`
                          : "—"}
                        {needsReview && (
                          <small className="admin-daily-warning-text">
                            Review questions
                          </small>
                        )}
                      </td>
                      <td>{day.xp_reward ?? "—"}</td>
                      <td>{day.id ? day.attempt_count : "—"}</td>
                      <td>
                        {day.id ? (
                          <button
                            type="button"
                            className="admin-text-button"
                            aria-expanded={expanded}
                            aria-controls={expanded ? previewId : undefined}
                            aria-label={
                              (expanded ? "Close" : "Preview") +
                              " challenge for " +
                              formatDate(day.challenge_date)
                            }
                            onClick={() => onPreview(day.id)}
                          >
                            {expanded ? "Close" : "View"}
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="admin-daily-preview-row">
                        <td colSpan={6} id={previewId}>
                          <ChallengePreview
                            result={previewResult}
                            onRetry={onRetryPreview}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

ChallengeTable.propTypes = {
  days: PropTypes.arrayOf(
    PropTypes.shape({
      challenge_date: PropTypes.string.isRequired,
      id: PropTypes.string,
      title: PropTypes.string,
      status: PropTypes.string.isRequired,
      xp_reward: PropTypes.number,
      assigned_questions: PropTypes.number.isRequired,
      published_questions: PropTypes.number.isRequired,
      attempt_count: PropTypes.number.isRequired,
    }).isRequired,
  ).isRequired,
  today: PropTypes.string.isRequired,
  heading: PropTypes.string.isRequired,
  emptyMessage: PropTypes.string.isRequired,
  previewRequest: PropTypes.shape({
    id: PropTypes.string.isRequired,
  }),
  previewResult: ChallengePreview.propTypes.result,
  onPreview: PropTypes.func.isRequired,
  onRetryPreview: PropTypes.func.isRequired,
};

export default function DailyChallengesAdmin() {
  const [range, setRange] = useState(defaultRange);
  const [request, setRequest] = useState(() => ({ ...range }));
  const [rangeError, setRangeError] = useState("");
  const [overviewResult, setOverviewResult] = useState(null);
  const [previewRequest, setPreviewRequest] = useState(null);
  const [previewResult, setPreviewResult] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadOverview() {
      try {
        const { data, error } = await supabase.rpc(
          "admin_get_daily_challenge_overview",
          {
            p_start_date: request.start,
            p_end_date: request.end,
          },
        );
        if (error) throw error;
        if (!data?.pool || !Array.isArray(data.days)) {
          throw new Error("Unexpected overview response.");
        }
        if (active) setOverviewResult({ request, data, error: "" });
      } catch (error) {
        if (active) {
          console.error("Could not load Daily Challenge overview:", error);
          setOverviewResult({
            request,
            data: null,
            error: "Could not load the Daily Challenges. Please try again.",
          });
        }
      }
    }

    loadOverview();
    return () => {
      active = false;
    };
  }, [request]);

  useEffect(() => {
    if (!previewRequest) return undefined;
    let active = true;

    async function loadPreview() {
      try {
        const { data, error } = await supabase.rpc(
          "admin_get_daily_challenge_preview",
          { p_challenge_id: previewRequest.id },
        );
        if (error) throw error;
        if (data?.id !== previewRequest.id || !Array.isArray(data.questions)) {
          throw new Error("Unexpected preview response.");
        }
        if (active)
          setPreviewResult({ request: previewRequest, data, error: "" });
      } catch (error) {
        if (active) {
          console.error("Could not load Daily Challenge preview:", error);
          setPreviewResult({
            request: previewRequest,
            data: null,
            error: "Could not load this challenge preview. Please try again.",
          });
        }
      }
    }

    loadPreview();
    return () => {
      active = false;
    };
  }, [previewRequest]);

  function loadRange(nextRange) {
    const error = validateRange(nextRange);
    setRangeError(error);
    if (error) return;
    setPreviewRequest(null);
    setPreviewResult(null);
    setRequest({ ...nextRange });
  }

  function handleDateSubmit(event) {
    event.preventDefault();
    loadRange(range);
  }

  function resetDates() {
    const nextRange = defaultRange();
    setRange(nextRange);
    loadRange(nextRange);
  }

  function handleScheduleChange(date) {
    // Retain the current overview window if the changed date is in it.
    // Otherwise move the overview to the edited day and the following week.
    const nextRange =
      date >= request.start && date <= request.end
        ? { start: request.start, end: request.end }
        : { start: date, end: utcDate(6, new Date(date + "T00:00:00Z")) };
    setRange(nextRange);
    loadRange(nextRange);
  }

  function togglePreview(id) {
    setPreviewRequest((current) => (current?.id === id ? null : { id }));
    setPreviewResult(null);
  }

  function retryPreview() {
    setPreviewRequest((current) => (current ? { id: current.id } : null));
  }

  // Tie each response to its request: slow responses from a previously
  // opened date range or preview cannot appear under a different selection.
  const currentOverview =
    overviewResult?.request === request ? overviewResult : null;
  const currentPreview =
    previewResult?.request === previewRequest ? previewResult : null;

  if (!overviewResult) {
    return <AppLoading message="Loading Daily Challenges..." />;
  }

  const overview = currentOverview?.data;
  const days = overview?.days ?? [];
  const today = utcDate();
  const upcoming = days.filter((day) => day.challenge_date >= today);
  const previous = days.filter((day) => day.challenge_date < today).reverse();
  const pool = overview?.pool;
  const publishedCount = days.filter(
    (day) => day.status === "published",
  ).length;
  const completionCount = days.reduce(
    (total, day) => total + day.attempt_count,
    0,
  );

  return (
    <div className="admin-dashboard admin-daily-admin">
      <section className="admin-page-heading">
        <div>
          <p className="admin-kicker">CONTENT</p>
          <h1>Daily Challenges</h1>
          <p>
            Review the automatic schedule and curate future Daily Challenges.
          </p>
        </div>
      </section>

      <DailyChallengeScheduler onChanged={handleScheduleChange} />

      <section className="admin-section">
        <div className="admin-section-heading">
          <h2>Challenge overview</h2>
          <Link className="admin-coming-soon" to="/admin/questions">
            Manage question bank →
          </Link>
        </div>

        <form className="admin-daily-range" onSubmit={handleDateSubmit}>
          <div className="admin-form-grid admin-daily-date-fields">
            <div className="admin-field">
              <label htmlFor="daily-range-start">From</label>
              <input
                id="daily-range-start"
                type="date"
                value={range.start}
                required
                onChange={(event) =>
                  setRange((current) => ({
                    ...current,
                    start: event.target.value,
                  }))
                }
              />
            </div>
            <div className="admin-field">
              <label htmlFor="daily-range-end">To</label>
              <input
                id="daily-range-end"
                type="date"
                value={range.end}
                required
                onChange={(event) =>
                  setRange((current) => ({
                    ...current,
                    end: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          <div className="admin-daily-range-actions">
            <button type="submit" className="admin-primary-action">
              Load dates
            </button>
            <button
              type="button"
              className="admin-secondary-action"
              onClick={resetDates}
            >
              Reset dates
            </button>
          </div>
          {rangeError && (
            <p className="admin-message error" role="alert">
              {rangeError}
            </p>
          )}
        </form>

        {!currentOverview && (
          <p className="admin-daily-muted" role="status">
            Loading selected dates…
          </p>
        )}
        {currentOverview?.error && (
          <div>
            <p className="admin-message error" role="alert">
              {currentOverview.error}
            </p>
            <button
              type="button"
              className="admin-secondary-action"
              onClick={() => loadRange(request)}
            >
              Try again
            </button>
          </div>
        )}

        {overview && (
          <>
            <div className="admin-daily-metrics">
              <div className="admin-content-card">
                <strong>{pool.eligible_questions}</strong>
                <span>Eligible published questions</span>
              </div>
              <div className="admin-content-card">
                <strong>{publishedCount}</strong>
                <span>Published challenges in range</span>
              </div>
              <div className="admin-content-card">
                <strong>{completionCount}</strong>
                <span>Completions in range</span>
              </div>
            </div>
            {pool.eligible_questions < 5 && (
              <p className="admin-message error" role="status">
                The automatic generator needs at least five eligible published
                questions. Add more questions to the pool.
              </p>
            )}
            {pool.eligible_questions === 5 && (
              <p className="admin-daily-warning" role="status">
                Only five questions are eligible, so automatic generation will
                reuse the same five questions until the pool grows.
              </p>
            )}
            {pool.supported_eligible_questions < pool.eligible_questions && (
              <p className="admin-daily-warning" role="status">
                {pool.eligible_questions - pool.supported_eligible_questions}{" "}
                eligible question(s) use a question type outside Version 1.
              </p>
            )}
            <p className="admin-daily-muted">
              Showing {formatDate(request.start)} to {formatDate(request.end)}.
              Dates are compared with today in UTC. Question totals show
              published / assigned. Future dates may not be generated yet.
            </p>

            <ChallengeTable
              days={upcoming}
              today={today}
              heading="Today and upcoming"
              emptyMessage="No current or upcoming dates in this range."
              previewRequest={previewRequest}
              previewResult={currentPreview}
              onPreview={togglePreview}
              onRetryPreview={retryPreview}
            />
            <ChallengeTable
              days={previous}
              today={today}
              heading="Previous dates"
              emptyMessage="No previous dates in this range."
              previewRequest={previewRequest}
              previewResult={currentPreview}
              onPreview={togglePreview}
              onRetryPreview={retryPreview}
            />
          </>
        )}
      </section>
    </div>
  );
}
