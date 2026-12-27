import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabase";
import "/styles/LessonQuestionsEditor.css";

const PAGE_SIZE = 20;
const SUPPORTED_TYPES = ["multiple_choice", "true_false"];
const BANK_COLUMNS =
  "id, prompt, question_type, status, answer_options(id, answer_text, is_correct, sort_order)";

function relation(value) {
  return Array.isArray(value) ? value[0] : value;
}

function lessonLabel(lesson, lessons) {
  const course = relation(lesson.courses);
  const topic = relation(course?.topics);
  const duplicateName = lessons.some(
    (item) =>
      item.id !== lesson.id &&
      item.name === lesson.name &&
      item.course_id === lesson.course_id,
  );
  return (
    [topic?.name, course?.name, lesson.name].filter(Boolean).join(" → ") +
    (duplicateName && lesson.slug ? ` / ${lesson.slug}` : "") +
    ` (${lesson.status})`
  );
}

function orderedAnswers(question) {
  return [...(question.answer_options ?? [])].sort(
    (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
  );
}

function isReady(question) {
  const answers = orderedAnswers(question);
  const texts = answers.map((answer) =>
    answer.answer_text.trim().toLowerCase(),
  );
  return (
    SUPPORTED_TYPES.includes(question.question_type) &&
    ["draft", "published"].includes(question.status) &&
    answers.length >= 2 &&
    answers.length <= 6 &&
    texts.every(Boolean) &&
    new Set(texts).size === answers.length &&
    answers.filter((answer) => answer.is_correct).length === 1 &&
    (question.question_type !== "true_false" ||
      (answers.length === 2 &&
        answers[0].answer_text === "True" &&
        answers[1].answer_text === "False"))
  );
}

function QuestionPreview({ question, position }) {
  const answers = orderedAnswers(question);
  return (
    <div className="admin-list-main lesson-questions-preview">
      <div className="admin-list-title-row">
        <h3>
          {position != null ? `${position}. ` : ""}
          {question.prompt}
        </h3>
        <span className={`admin-status-badge ${question.status}`}>
          {question.status}
        </span>
      </div>
      <p className="admin-list-slug">
        {question.question_type.replaceAll("_", " ")}
        {" · "}
        {answers.length} {answers.length === 1 ? "answer" : "answers"}
      </p>
      <details>
        <summary>Preview answers</summary>
        {answers.length === 0 ? (
          <p>No saved answers.</p>
        ) : (
          <ul>
            {answers.map((answer) => (
              <li key={answer.id}>
                {answer.answer_text}
                {answer.is_correct && <strong> — Correct</strong>}
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

QuestionPreview.propTypes = {
  question: PropTypes.object.isRequired,
  position: PropTypes.number,
};

export default function LessonQuestionsEditor({
  lessons,
  lessonId,
  onLessonChange,
  lockedToEditor,
  parentBusy,
  onStateChange,
}) {
  const [snapshot, setSnapshot] = useState(null);
  const [assigned, setAssigned] = useState([]);
  const [loading, setLoading] = useState(!!lessonId);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [bankRefresh, setBankRefresh] = useState(0);
  const [bank, setBank] = useState([]);
  const [bankTotal, setBankTotal] = useState(0);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankError, setBankError] = useState("");

  const currentSnapshot = snapshot?.lessonId === lessonId ? snapshot : null;
  const editable = !!currentSnapshot?.editable && !loading && !loadError;
  const currentIds = assigned.map((question) => question.id);
  const dirty =
    !!currentSnapshot &&
    JSON.stringify(currentSnapshot.ids) !== JSON.stringify(currentIds);
  const selectedIds = new Set(currentIds);
  const interactionBusy = saving || parentBusy;

  useEffect(() => {
    onStateChange({ lessonId, dirty, saving });
  }, [lessonId, dirty, saving, onStateChange]);

  useEffect(() => {
    if (!lessonId) return;
    let active = true;
    async function loadAssignments() {
      setLoading(true);
      setLoadError("");
      setError("");
      const { data, error: requestError } = await supabase.rpc(
        "admin_get_lesson_question_assignments",
        { p_lesson_id: lessonId },
      );
      if (!active) return;
      if (requestError || !data || !Array.isArray(data.questions)) {
        console.error("Could not load lesson questions:", requestError);
        setSnapshot(null);
        setAssigned([]);
        setLoadError(
          "Could not load this lesson's questions. Please try again.",
        );
      } else {
        setSnapshot({
          lessonId,
          editable: data.editable,
          status: data.status,
          hasHistory: data.has_history,
          ids: data.questions.map((question) => question.id),
          questions: data.questions,
        });
        setAssigned(data.questions);
      }
      setLoading(false);
    }
    loadAssignments();
    return () => {
      active = false;
    };
  }, [lessonId, refresh]);

  useEffect(() => {
    if (!editable) return;
    let active = true;
    async function loadBank() {
      setBankLoading(true);
      setBankError("");
      const start = page * PAGE_SIZE;
      let query = supabase
        .from("questions")
        .select(BANK_COLUMNS, { count: "exact" })
        .in("status", ["draft", "published"])
        .in("question_type", SUPPORTED_TYPES)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + PAGE_SIZE - 1);
      if (search) {
        // Escape wildcard characters for a literal substring search.
        const literal = search.replace(/[\\%_]/g, "\\$&");
        query = query.ilike("prompt", `%${literal}%`);
      }
      const { data, count, error: requestError } = await query;
      if (!active) return;
      if (requestError) {
        console.error("Could not load question bank:", requestError);
        setBank([]);
        setBankTotal(0);
        setBankError("Could not load the question bank. Please try again.");
      } else {
        setBank(data ?? []);
        setBankTotal(count ?? 0);
      }
      setBankLoading(false);
    }
    loadBank();
    return () => {
      active = false;
    };
  }, [editable, lessonId, page, search, bankRefresh]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function selectLesson(event) {
    if (interactionBusy || lockedToEditor) return;
    if (
      dirty &&
      !window.confirm("Discard unsaved question assignment changes?")
    )
      return;
    // The parent keys this component by lesson ID. Switching lessons
    // remounts it with a clean snapshot, search and assignment state.
    onLessonChange(event.target.value);
  }

  function changeAssignments(next) {
    if (!editable || interactionBusy) return;
    setAssigned(next);
    setMessage("");
    setError("");
  }

  function move(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= assigned.length) return;
    const next = [...assigned];
    [next[index], next[target]] = [next[target], next[index]];
    changeAssignments(next);
  }

  function add(question) {
    if (!isReady(question) || selectedIds.has(question.id)) return;
    changeAssignments([...assigned, question]);
  }

  function submitSearch(event) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(0);
    setBankRefresh((current) => current + 1);
  }

  async function saveAssignments() {
    if (!editable || interactionBusy || !dirty) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const { error: requestError } = await supabase.rpc(
        "admin_save_lesson_question_assignments",
        {
          p_lesson_id: lessonId,
          p_expected_question_ids: currentSnapshot.ids,
          p_question_ids: currentIds,
        },
      );
      if (requestError) {
        console.error("Could not save lesson questions:", requestError);
        setError(
          requestError.message || "Could not save the lesson questions.",
        );
        return;
      }
      setSnapshot((previous) => ({
        ...previous,
        ids: currentIds,
        questions: assigned,
      }));
      setMessage("Lesson questions saved.");
    } catch (requestError) {
      console.error("Could not save lesson questions:", requestError);
      setError(
        "Could not confirm the save. Reload the assignments before retrying.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-section lesson-questions-editor">
      <div className="admin-section-heading">
        <div>
          <h2>Lesson questions</h2>
          <p className="admin-list-description">
            Build a quiz from the question bank and set its question order.
          </p>
        </div>
      </div>
      <div className="admin-field">
        <label htmlFor="lesson-questions-select">
          {lockedToEditor ? "Lesson being edited" : "Choose a lesson"}
        </label>
        <select
          id="lesson-questions-select"
          value={lessonId}
          onChange={selectLesson}
          disabled={interactionBusy || lockedToEditor}
        >
          <option value="">Select a lesson</option>
          {lessons.map((lesson) => (
            <option value={lesson.id} key={lesson.id}>
              {lessonLabel(lesson, lessons)}
            </option>
          ))}
        </select>
        {lockedToEditor && (
          <small>
            Close the lesson editor above to choose a different lesson.
          </small>
        )}
      </div>
      {!lessonId && (
        <p className="admin-list-description">
          Select a saved lesson to view or manage its questions.
        </p>
      )}
      {lessonId && loading && <p role="status">Loading lesson questions...</p>}
      {loadError && (
        <div>
          <p className="admin-message error" role="alert">
            {loadError}
          </p>
          <button
            type="button"
            className="admin-secondary-action"
            onClick={() => setRefresh((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {currentSnapshot && !loading && !loadError && (
        <>
          {!editable && (
            <p className="admin-message" role="status">
              {currentSnapshot.hasHistory
                ? "Read-only: this lesson has learner history."
                : "Read-only: only unused draft lessons can be edited in this stage."}
            </p>
          )}
          <div className="lesson-questions-header">
            <h3>Assigned questions ({assigned.length})</h3>
            {editable && (
              <button
                type="button"
                className="admin-text-button"
                disabled={interactionBusy}
                onClick={() => {
                  if (
                    !dirty ||
                    window.confirm("Discard unsaved changes and reload?")
                  ) {
                    setMessage("");
                    setRefresh((n) => n + 1);
                  }
                }}
              >
                Reload saved questions
              </button>
            )}
          </div>
          {assigned.length === 0 ? (
            <p className="admin-list-description">No questions assigned yet.</p>
          ) : (
            <div className="admin-list">
              {assigned.map((question, index) => (
                <article key={question.id} className="admin-list-item">
                  <QuestionPreview question={question} position={index + 1} />
                  {editable && (
                    <div className="lesson-questions-actions">
                      <button
                        type="button"
                        className="admin-secondary-action"
                        aria-label={`Move question ${index + 1} up`}
                        disabled={interactionBusy || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="admin-secondary-action"
                        aria-label={`Move question ${index + 1} down`}
                        disabled={
                          interactionBusy || index === assigned.length - 1
                        }
                        onClick={() => move(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="admin-secondary-action"
                        disabled={interactionBusy}
                        onClick={() =>
                          changeAssignments(
                            assigned.filter((item) => item.id !== question.id),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
          {editable && (
            <>
              <p className="admin-list-description">
                Draft questions are not visible to learners. Save and validate
                answers before assigning questions; assigned draft answers are
                protected from editing until unassigned.
              </p>
              {error && (
                <p className="admin-message error" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p className="admin-message success" role="status">
                  {message}
                </p>
              )}
              <div className="lesson-questions-actions">
                <button
                  type="button"
                  className="admin-primary-action"
                  disabled={interactionBusy || !dirty}
                  onClick={saveAssignments}
                >
                  {saving ? "Saving..." : "Save question assignments"}
                </button>
                {dirty && (
                  <button
                    type="button"
                    className="admin-secondary-action"
                    disabled={interactionBusy}
                    onClick={() => changeAssignments(currentSnapshot.questions)}
                  >
                    Discard changes
                  </button>
                )}
                {dirty && <span role="status">Unsaved changes</span>}
              </div>
              <div className="lesson-questions-bank">
                <h3>Question bank</h3>
                <form
                  className="lesson-questions-search"
                  onSubmit={submitSearch}
                >
                  <div className="admin-field">
                    <label htmlFor="lesson-question-search">
                      Search question prompts
                    </label>
                    <input
                      id="lesson-question-search"
                      type="search"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder="e.g. Roman emperors"
                    />
                  </div>
                  <button type="submit" className="admin-secondary-action">
                    Search
                  </button>
                </form>
                {bankLoading ? (
                  <p role="status">Loading question bank...</p>
                ) : bankError ? (
                  <div>
                    <p className="admin-message error" role="alert">
                      {bankError}
                    </p>
                    <button
                      type="button"
                      className="admin-secondary-action"
                      onClick={() => setBankRefresh((n) => n + 1)}
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <>
                    {bank.length === 0 ? (
                      <p>No matching questions on this page.</p>
                    ) : (
                      <div className="admin-list">
                        {bank.map((question) => {
                          const alreadyAdded = selectedIds.has(question.id);
                          const ready = isReady(question);
                          return (
                            <article
                              key={question.id}
                              className="admin-list-item"
                            >
                              <QuestionPreview question={question} />
                              <div className="admin-list-meta">
                                {!alreadyAdded && !ready && (
                                  <span>Complete answers first</span>
                                )}
                                <button
                                  type="button"
                                  className="admin-secondary-action"
                                  disabled={
                                    interactionBusy || alreadyAdded || !ready
                                  }
                                  onClick={() => add(question)}
                                >
                                  {alreadyAdded ? "Assigned" : "Add question"}
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                    <div className="lesson-questions-pagination">
                      <button
                        type="button"
                        className="admin-secondary-action"
                        disabled={page === 0}
                        onClick={() => setPage((n) => n - 1)}
                      >
                        Previous
                      </button>
                      <span>
                        Page {page + 1} of{" "}
                        {Math.max(1, Math.ceil(bankTotal / PAGE_SIZE))}
                      </span>
                      <button
                        type="button"
                        className="admin-secondary-action"
                        disabled={(page + 1) * PAGE_SIZE >= bankTotal}
                        onClick={() => setPage((n) => n + 1)}
                      >
                        Next
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

LessonQuestionsEditor.propTypes = {
  lessons: PropTypes.arrayOf(PropTypes.object).isRequired,
  lessonId: PropTypes.string.isRequired,
  onLessonChange: PropTypes.func.isRequired,
  lockedToEditor: PropTypes.bool.isRequired,
  parentBusy: PropTypes.bool.isRequired,
  onStateChange: PropTypes.func.isRequired,
};
