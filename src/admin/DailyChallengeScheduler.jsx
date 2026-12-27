import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";

import { supabase } from "../lib/supabase";
import "../../styles/DailyChallengeScheduler.css";

const REQUIRED_QUESTIONS = 5;
const PAGE_SIZE = 20;
const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function utcDay(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function formatDate(value) {
  return DATE_FORMAT.format(new Date(value + "T00:00:00Z"));
}

function idsOf(questions) {
  return questions.map((question) => question.id);
}

function sameOrder(first, second) {
  return (
    first.length === second.length &&
    first.every((id, index) => id === second[index])
  );
}

function questionTypeLabel(type) {
  if (type === "true_false") return "True / false";
  if (type === "multiple_choice") return "Multiple choice";
  return typeof type === "string" ? type.replaceAll("_", " ") : "Unknown type";
}

function errorMessage(error, fallback) {
  // Deliberately expose only the validation messages raised by the RPCs.
  return typeof error?.message === "string" && error.code === "P0001"
    ? error.message
    : fallback;
}

function QuestionDetails({ question }) {
  return (
    <details className="admin-scheduler-preview">
      <summary>Preview answers</summary>
      {question.image_url && (
        <img src={question.image_url} alt="Question image" loading="lazy" />
      )}
      <ul className="admin-daily-answers">
        {question.answer_options.map((option) => (
          <li key={option.id} className={option.is_correct ? "is-correct" : ""}>
            <span>{option.answer_text}</span>
            {option.is_correct && <strong>Correct answer</strong>}
          </li>
        ))}
      </ul>
      {question.explanation && (
        <p className="admin-daily-explanation">
          <strong>Explanation: </strong>
          {question.explanation}
        </p>
      )}
    </details>
  );
}

QuestionDetails.propTypes = {
  question: PropTypes.shape({
    image_url: PropTypes.string,
    explanation: PropTypes.string,
    answer_options: PropTypes.arrayOf(
      PropTypes.shape({
        id: PropTypes.string.isRequired,
        answer_text: PropTypes.string.isRequired,
        is_correct: PropTypes.bool.isRequired,
      }).isRequired,
    ).isRequired,
  }).isRequired,
};

export default function DailyChallengeScheduler({ onChanged }) {
  const [open, setOpen] = useState(false);
  const [dateInput, setDateInput] = useState(() => utcDay(2));
  const [loaded, setLoaded] = useState(null);
  const [selected, setSelected] = useState([]);
  const [dateLoading, setDateLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchRequest, setSearchRequest] = useState(null);
  const [searchResult, setSearchResult] = useState(null);
  const busyRef = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const minDate = utcDay(2);
  const maxDate = utcDay(365);
  const editable = !!loaded?.editable;
  const busy = dateLoading || saving;
  const selectedIds = idsOf(selected);
  const dirty = !!loaded && !sameOrder(loaded.originalIds, selectedIds);
  const dateMatches = loaded?.date === dateInput;
  const validDate = !!dateInput && dateInput >= minDate && dateInput <= maxDate;
  const canEdit = editable && dateMatches && validDate && !busy;
  const canSave =
    canEdit &&
    dirty &&
    selected.length === REQUIRED_QUESTIONS &&
    new Set(selectedIds).size === REQUIRED_QUESTIONS;
  const currentSearch =
    searchResult?.request === searchRequest ? searchResult : null;
  const pool = currentSearch?.data;
  const searchLoading = open && editable && !!searchRequest && !currentSearch;

  useEffect(() => {
    if (!open || !editable || !searchRequest) return undefined;
    let active = true;

    async function loadPool() {
      try {
        const { data, error: rpcError } = await supabase.rpc(
          "admin_search_daily_challenge_questions",
          {
            p_search: searchRequest.text,
            p_offset: searchRequest.offset,
            p_limit: PAGE_SIZE,
          },
        );
        if (rpcError) throw rpcError;
        if (
          !data ||
          !Array.isArray(data.questions) ||
          !Number.isFinite(data.total) ||
          !Number.isFinite(data.eligible_count)
        ) {
          throw new Error("Unexpected question pool response.");
        }
        if (active) setSearchResult({ request: searchRequest, data });
      } catch (rpcError) {
        if (active) {
          console.error("Daily Challenge question search failed:", rpcError);
          setSearchResult({
            request: searchRequest,
            error: "Could not load the eligible questions. Please try again.",
          });
        }
      }
    }

    loadPool();
    return () => {
      active = false;
    };
  }, [open, editable, searchRequest]);

  function clearFeedback() {
    setError("");
    setMessage("");
  }

  function discardEditor() {
    setLoaded(null);
    setSelected([]);
    setSearchRequest(null);
    setSearchResult(null);
    setSearchInput("");
    clearFeedback();
  }

  function toggleEditor() {
    if (busyRef.current) return;
    if (
      open &&
      dirty &&
      !window.confirm("Discard your unsaved question changes?")
    )
      return;
    if (open) discardEditor();
    else setDateInput(utcDay(2));
    setOpen((current) => !current);
  }

  async function loadDate(event) {
    event.preventDefault();
    if (busyRef.current) return;
    if (!validDate) {
      setError("Choose a date 2 to 365 days ahead of today (UTC).");
      return;
    }
    if (
      dirty &&
      !window.confirm(
        "Discard your unsaved question changes and load this date?",
      )
    )
      return;

    const targetDate = dateInput;
    busyRef.current = true;
    setDateLoading(true);
    discardEditor();

    try {
      const { data, error: rpcError } = await supabase.rpc(
        "admin_get_daily_challenge_overview",
        { p_start_date: targetDate, p_end_date: targetDate },
      );
      if (rpcError) throw rpcError;
      if (
        !Array.isArray(data?.days) ||
        data.days.length !== 1 ||
        data.days[0].challenge_date !== targetDate
      ) {
        throw new Error("Unexpected date response.");
      }
      const day = data.days[0];
      let questions = [];
      let status = day.status;
      let reason = "";
      if (day.id) {
        if (day.attempt_count > 0)
          reason = "This challenge has learner history and is read-only.";
        else if (day.status !== "published")
          reason = "Only published future challenges can be revised here.";

        const { data: preview, error: previewError } = await supabase.rpc(
          "admin_get_daily_challenge_preview",
          { p_challenge_id: day.id },
        );
        if (previewError) throw previewError;
        if (
          preview?.id !== day.id ||
          preview.challenge_date !== targetDate ||
          !Array.isArray(preview.questions)
        ) {
          throw new Error("Unexpected challenge preview.");
        }
        questions = preview.questions;
        status = preview.status;
        if (preview.attempt_count > 0)
          reason = "This challenge has learner history and is read-only.";
        else if (preview.status !== "published")
          reason = "Only published future challenges can be revised here.";
      }

      if (!mounted.current) return;
      setLoaded({
        date: targetDate,
        id: day.id ?? null,
        status,
        originalIds: idsOf(questions),
        xp: day.xp_reward ?? 25,
        editable: !reason,
        reason,
      });
      setSelected(questions);
      if (!reason) setSearchRequest({ text: "", offset: 0 });
    } catch (rpcError) {
      if (mounted.current) {
        console.error(
          "Could not load the selected Daily Challenge date:",
          rpcError,
        );
        setError(
          errorMessage(rpcError, "Could not load this date. Please try again."),
        );
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setDateLoading(false);
    }
  }

  function handleSearch(event) {
    event.preventDefault();
    if (!canEdit) return;
    setSearchRequest({ text: searchInput.trim(), offset: 0 });
  }

  function addQuestion(question) {
    if (!canEdit || busyRef.current) return;
    clearFeedback();
    setSelected((current) => {
      if (
        current.length >= REQUIRED_QUESTIONS ||
        current.some((item) => item.id === question.id)
      )
        return current;
      return [...current, question];
    });
  }

  function removeQuestion(id) {
    if (!canEdit || busyRef.current) return;
    clearFeedback();
    setSelected((current) => current.filter((question) => question.id !== id));
  }

  function moveQuestion(index, offset) {
    if (!canEdit || busyRef.current) return;
    clearFeedback();
    setSelected((current) => {
      const nextIndex = index + offset;
      if (
        index < 0 ||
        index >= current.length ||
        nextIndex < 0 ||
        nextIndex >= current.length
      )
        return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  async function saveChallenge() {
    if (!canSave || busyRef.current) return;
    const date = loaded.date;
    const action = loaded.id
      ? "Save revised questions for"
      : "Schedule a challenge for";
    if (
      !window.confirm(
        action +
          " " +
          formatDate(date) +
          "? These questions will be published for that date.",
      )
    )
      return;

    busyRef.current = true;
    setSaving(true);
    clearFeedback();

    try {
      const { data, error: rpcError } = await supabase.rpc(
        "admin_save_daily_challenge",
        {
          p_challenge_date: date,
          p_expected_challenge_id: loaded.id,
          p_expected_question_ids: loaded.originalIds,
          p_question_ids: selectedIds,
        },
      );
      if (rpcError) throw rpcError;
      if (typeof data !== "string" || (loaded.id && data !== loaded.id)) {
        throw new Error("Unexpected save response.");
      }
      if (!mounted.current) return;
      setLoaded({
        ...loaded,
        id: data,
        status: "published",
        originalIds: selectedIds,
      });
      setMessage("Challenge scheduled for " + formatDate(date) + ".");
      onChanged(date);
    } catch (rpcError) {
      if (mounted.current) {
        console.error("Daily Challenge scheduling failed:", rpcError);
        setError(
          errorMessage(
            rpcError,
            "Could not save the challenge. Reload the date before trying again.",
          ),
        );
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  async function cancelChallenge() {
    if (!canEdit || !loaded?.id || dirty || busyRef.current) return;
    const date = loaded.date;
    if (
      !window.confirm(
        "Cancel the scheduled challenge for " +
          formatDate(date) +
          "? This removes that future challenge, not the questions themselves. The automatic generator can fill the date later.",
      )
    )
      return;

    busyRef.current = true;
    setSaving(true);
    clearFeedback();

    try {
      const { error: rpcError } = await supabase.rpc(
        "admin_cancel_future_daily_challenge",
        {
          p_challenge_date: date,
          p_expected_challenge_id: loaded.id,
          p_expected_question_ids: loaded.originalIds,
        },
      );
      if (rpcError) throw rpcError;
      if (!mounted.current) return;
      setLoaded({
        ...loaded,
        id: null,
        status: "not_generated",
        originalIds: [],
        xp: 25,
      });
      setSelected([]);
      setSearchInput("");
      setSearchRequest({ text: "", offset: 0 });
      setMessage(
        "Scheduled challenge cancelled. The date can be generated automatically later.",
      );
      onChanged(date);
    } catch (rpcError) {
      if (mounted.current) {
        console.error("Daily Challenge cancellation failed:", rpcError);
        setError(
          errorMessage(
            rpcError,
            "Could not cancel the challenge. Reload the date before trying again.",
          ),
        );
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section className="admin-section admin-scheduler">
      <div className={"admin-scheduler-heading" + (open ? " is-open" : "")}>
        <div>
          <h2>Manual scheduling</h2>
          <p>
            Choose five questions for a future date, or revise an unused
            scheduled challenge.
          </p>
        </div>
        <button
          type="button"
          className={open ? "admin-secondary-action" : "admin-primary-action"}
          onClick={toggleEditor}
          disabled={busy}
          aria-expanded={open}
          aria-controls={open ? "daily-scheduling-editor" : undefined}
        >
          {open ? "Close editor" : "Schedule challenge"}
        </button>
      </div>

      {open && (
        <div id="daily-scheduling-editor" className="admin-scheduler-editor">
          <form className="admin-scheduler-date-form" onSubmit={loadDate}>
            <div className="admin-field">
              <label htmlFor="daily-schedule-date">Challenge date (UTC)</label>
              <input
                id="daily-schedule-date"
                type="date"
                min={minDate}
                max={maxDate}
                value={dateInput}
                required
                disabled={busy}
                onChange={(event) => {
                  setDateInput(event.target.value);
                  clearFeedback();
                }}
              />
            </div>
            <button
              type="submit"
              className="admin-primary-action"
              disabled={busy || !validDate}
            >
              {dateLoading ? "Loading date…" : "Load date"}
            </button>
          </form>
          <p className="admin-scheduler-note">
            Dates 2–365 days ahead can be edited. Today, tomorrow and completed
            challenges are protected.
          </p>
          {dateLoading && <p role="status">Loading saved challenge…</p>}
          {loaded && !dateMatches && (
            <p className="admin-message error" role="status">
              Load your chosen date before changing the quiz.
            </p>
          )}
          {loaded && (
            <div className="admin-scheduler-loaded">
              <div className="admin-scheduler-status">
                <h3>{formatDate(loaded.date)}</h3>
                <span
                  className={
                    "admin-status-badge " +
                    (loaded.id ? loaded.status : "draft")
                  }
                >
                  {!loaded.id
                    ? "Not scheduled"
                    : loaded.status === "published"
                      ? "Scheduled"
                      : loaded.status}
                </span>
                <span>{loaded.xp} XP maximum</span>
              </div>
              {loaded.reason && (
                <p className="admin-message error" role="status">
                  {loaded.reason}
                </p>
              )}
              <div className="admin-scheduler-section">
                <h3>
                  Selected questions ({selected.length}/{REQUIRED_QUESTIONS})
                </h3>
                {!selected.length && (
                  <p className="admin-scheduler-note">
                    Add questions from the eligible pool below.
                  </p>
                )}
                <ol className="admin-scheduler-list">
                  {selected.map((question, index) => (
                    <li className="admin-scheduler-question" key={question.id}>
                      <div className="admin-scheduler-question-main">
                        <h4>
                          {index + 1}. {question.prompt}
                        </h4>
                        <p className="admin-scheduler-type">
                          {questionTypeLabel(question.question_type)}
                        </p>
                        {(question.daily_eligible === false ||
                          (question.status &&
                            question.status !== "published")) && (
                          <p className="admin-scheduler-warning">
                            This question is no longer eligible. Replace it
                            before saving.
                          </p>
                        )}
                        <QuestionDetails question={question} />
                      </div>
                      {editable && (
                        <div className="admin-scheduler-question-actions">
                          <button
                            type="button"
                            className="admin-secondary-action"
                            aria-label={"Move question " + (index + 1) + " up"}
                            disabled={!canEdit || index === 0}
                            onClick={() => moveQuestion(index, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="admin-secondary-action"
                            aria-label={
                              "Move question " + (index + 1) + " down"
                            }
                            disabled={!canEdit || index === selected.length - 1}
                            onClick={() => moveQuestion(index, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="admin-secondary-action"
                            disabled={!canEdit}
                            onClick={() => removeQuestion(question.id)}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
                {editable && (
                  <div className="admin-scheduler-save-actions">
                    <button
                      type="button"
                      className="admin-primary-action"
                      onClick={saveChallenge}
                      disabled={!canSave}
                    >
                      {saving
                        ? "Working…"
                        : loaded.id
                          ? "Save revised questions"
                          : "Publish scheduled challenge"}
                    </button>
                    {loaded.id && (
                      <button
                        type="button"
                        className="admin-scheduler-cancel"
                        onClick={cancelChallenge}
                        disabled={!canEdit || dirty}
                      >
                        Cancel scheduled challenge
                      </button>
                    )}
                  </div>
                )}
                {loaded.id && dirty && (
                  <p className="admin-scheduler-note">
                    Save or reload the date before cancelling the scheduled
                    challenge.
                  </p>
                )}
                {message && (
                  <p className="admin-message success" role="status">
                    {message}
                  </p>
                )}
                {error && (
                  <p className="admin-message error" role="alert">
                    {error}
                  </p>
                )}
              </div>

              {editable && (
                <div className="admin-scheduler-section">
                  <div className="admin-scheduler-pool-heading">
                    <h3>Eligible question pool</h3>
                    <Link className="admin-coming-soon" to="/admin/questions">
                      Manage question bank →
                    </Link>
                  </div>
                  <form
                    className="admin-scheduler-search"
                    onSubmit={handleSearch}
                  >
                    <div className="admin-field">
                      <label htmlFor="daily-question-search">
                        Search questions
                      </label>
                      <input
                        id="daily-question-search"
                        type="search"
                        value={searchInput}
                        maxLength={200}
                        placeholder="Search question text"
                        disabled={!canEdit}
                        onChange={(event) => setSearchInput(event.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      className="admin-secondary-action"
                      disabled={!canEdit}
                    >
                      Search
                    </button>
                  </form>
                  {searchLoading && (
                    <p role="status">Loading eligible questions…</p>
                  )}
                  {currentSearch?.error && (
                    <div>
                      <p className="admin-message error" role="alert">
                        {currentSearch.error}
                      </p>
                      <button
                        type="button"
                        className="admin-secondary-action"
                        onClick={() => setSearchRequest({ ...searchRequest })}
                        disabled={!canEdit}
                      >
                        Try again
                      </button>
                    </div>
                  )}
                  {pool && (
                    <>
                      <p className="admin-scheduler-note">
                        {pool.eligible_count} valid eligible questions ·{" "}
                        {pool.total} matching search
                      </p>
                      {pool.eligible_count < REQUIRED_QUESTIONS && (
                        <p className="admin-message error" role="status">
                          Add more valid eligible questions before scheduling.
                        </p>
                      )}
                      {!pool.questions.length && (
                        <p>No questions match your search.</p>
                      )}
                      <ul className="admin-scheduler-list">
                        {pool.questions.map((question) => {
                          const alreadySelected = selectedIds.includes(
                            question.id,
                          );
                          return (
                            <li
                              className="admin-scheduler-question"
                              key={question.id}
                            >
                              <div className="admin-scheduler-question-main">
                                <h4>{question.prompt}</h4>
                                <p className="admin-scheduler-type">
                                  {questionTypeLabel(question.question_type)}
                                </p>
                                <QuestionDetails question={question} />
                              </div>
                              <button
                                type="button"
                                className="admin-secondary-action"
                                disabled={
                                  !canEdit ||
                                  alreadySelected ||
                                  selected.length >= REQUIRED_QUESTIONS
                                }
                                onClick={() => addQuestion(question)}
                              >
                                {alreadySelected ? "Added" : "Add"}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {(searchRequest.offset > 0 ||
                        searchRequest.offset + PAGE_SIZE < pool.total) && (
                        <div className="admin-scheduler-pagination">
                          <button
                            type="button"
                            className="admin-secondary-action"
                            disabled={!canEdit || searchRequest.offset === 0}
                            onClick={() =>
                              setSearchRequest({
                                ...searchRequest,
                                offset: Math.max(
                                  0,
                                  searchRequest.offset - PAGE_SIZE,
                                ),
                              })
                            }
                          >
                            Previous
                          </button>
                          <span>
                            Page{" "}
                            {Math.floor(searchRequest.offset / PAGE_SIZE) + 1}
                          </span>
                          <button
                            type="button"
                            className="admin-secondary-action"
                            disabled={
                              !canEdit ||
                              searchRequest.offset + PAGE_SIZE >= pool.total
                            }
                            onClick={() =>
                              setSearchRequest({
                                ...searchRequest,
                                offset: searchRequest.offset + PAGE_SIZE,
                              })
                            }
                          >
                            Next
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {!loaded && error && (
            <p className="admin-message error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

DailyChallengeScheduler.propTypes = {
  onChanged: PropTypes.func.isRequired,
};
