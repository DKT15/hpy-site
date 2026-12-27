import { useCallback, useEffect, useState } from "react";

import { supabase } from "../lib/supabase";
import AppLoading from "../components/AppLoading";
import ContentImageUploader from "./ContentImageUploader";
import QuestionAnswersEditor from "./QuestionAnswersEditor";
import {
  useContentDeletion,
  ContentDeleteAction,
  ContentDeleteNotice,
} from "./ContentDeleteAction";

const QUESTION_TYPES = [
  ["multiple_choice", "Multiple choice"],
  ["true_false", "True / false"],
  ["chronology", "Chronology"],
  ["match_pairs", "Match pairs"],
  ["image_select", "Image select"],
  ["map_select", "Map select"],
  ["timeline_position", "Timeline position"],
  ["short_answer", "Short answer"],
];
const SUPPORTED_TYPES = ["multiple_choice", "true_false"];

const EMPTY_FORM = {
  question_type: "multiple_choice",
  prompt: "",
  explanation: "",
  status: "draft",
  daily_eligible: false,
};

const PAGE_SIZE = 50;
const EDITABLE_STATUSES = ["draft", "archived"];
const QUESTION_COLUMNS =
  "id, question_type, prompt, explanation, image_url, status, daily_eligible, created_at, updated_at";

function getTypeLabel(type) {
  return QUESTION_TYPES.find(([value]) => value === type)?.[1] ?? type;
}

export default function QuestionsAdmin() {
  const [questions, setQuestions] = useState([]);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [answersBusy, setAnswersBusy] = useState(false);
  const [publishingId, setPublishingId] = useState(null);
  const deletion = useContentDeletion("question");
  const deleting = !!deletion.deletingId;
  const [publishFeedback, setPublishFeedback] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const editingId = editingQuestion?.id ?? null;
  const readOnly =
    !!editingQuestion && !EDITABLE_STATUSES.includes(editingQuestion.status);

  /* LOAD QUESTION BANK */
  const loadQuestions = useCallback(async (pageIndex) => {
    setLoading(true);
    setLoadError("");

    const start = pageIndex * PAGE_SIZE;
    const {
      data,
      count,
      error: queryError,
    } = await supabase
      .from("questions")
      .select(QUESTION_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + PAGE_SIZE - 1);

    if (queryError) {
      console.error("Could not load admin questions:", queryError);
      setLoadError("Could not load the question bank.");
      setLoading(false);
      return;
    }

    setQuestions(data ?? []);
    setTotal(count ?? 0);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadQuestions(page);
  }, [page, loadQuestions]);

  /* FORM HELPERS */
  function clearEditor() {
    setEditingQuestion(null);
    setForm({ ...EMPTY_FORM });
    setError("");
  }

  function resetForm() {
    clearEditor();
    setMessage("");
  }

  function changeField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function handleEdit(question) {
    if (saving || answersBusy || publishingId || deleting) return;
    setEditingQuestion(question);
    setForm({
      question_type: question.question_type,
      prompt: question.prompt ?? "",
      explanation: question.explanation ?? "",
      status: question.status,
      daily_eligible: question.daily_eligible,
    });
    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* IMAGE MANAGEMENT */
  async function handleImageChange(imageUrl) {
    const questionId = editingId;

    if (!questionId || readOnly) {
      throw new Error("Select an editable question before changing its image.");
    }

    const { error: imageError } = await supabase
      .from("questions")
      .update({ image_url: imageUrl, updated_at: new Date().toISOString() })
      .eq("id", questionId)
      .in("status", EDITABLE_STATUSES)
      .select("id")
      .single();

    if (imageError) throw imageError;

    setEditingQuestion((current) =>
      current?.id === questionId
        ? { ...current, image_url: imageUrl }
        : current,
    );
    setQuestions((current) =>
      current.map((question) =>
        question.id === questionId
          ? { ...question, image_url: imageUrl }
          : question,
      ),
    );
  }

  /* SAVE QUESTION METADATA — no answer/config writes yet */
  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || answersBusy || publishingId || deleting || readOnly) return;

    setError("");
    setMessage("");

    const prompt = form.prompt.trim();
    const explanation = form.explanation.trim();

    if (!prompt) {
      setError("Question prompt is required.");
      return;
    }
    if (!editingId && !SUPPORTED_TYPES.includes(form.question_type)) {
      setError("Choose multiple choice or true / false.");
      return;
    }
    if (!EDITABLE_STATUSES.includes(form.status)) {
      setError(
        "Use Publish in the question bank to validate and publish a saved draft.",
      );
      return;
    }

    const payload = {
      prompt,
      explanation: explanation || null,
      status: form.status,
      daily_eligible: form.daily_eligible,
      updated_at: new Date().toISOString(),
    };

    // Existing question types/config and answer IDs are preserved.
    if (!editingId) payload.question_type = form.question_type;

    setSaving(true);

    const result = editingId
      ? await supabase
          .from("questions")
          .update(payload)
          .eq("id", editingId)
          .in("status", EDITABLE_STATUSES)
          .select("id")
          .single()
      : await supabase.from("questions").insert(payload).select("id").single();

    if (result.error) {
      console.error("Could not save question:", result.error);
      setError(
        "Could not save the question. Check the database response in the console.",
      );
      setSaving(false);
      return;
    }

    const wasEditing = !!editingId;
    clearEditor();
    setMessage(
      wasEditing
        ? "Question updated."
        : "Question created. Edit it to add answers and an image.",
    );

    if (!wasEditing && page !== 0) {
      setPage(0);
    } else {
      await loadQuestions(page);
    }
    setSaving(false);
  }

  /* PUBLISH THE SAVED DRAFT — validate everything on the server. */
  async function handlePublish(question) {
    if (
      saving ||
      answersBusy ||
      publishingId ||
      deleting ||
      editingId ||
      question.status !== "draft" ||
      !SUPPORTED_TYPES.includes(question.question_type)
    )
      return;

    if (
      !window.confirm(
        "Publish this saved question? Its details and answers will become read-only in the admin dashboard.",
      )
    )
      return;

    setPublishingId(question.id);
    setPublishFeedback(null);

    try {
      const { error: publishError } = await supabase.rpc(
        "admin_publish_question",
        {
          p_question_id: question.id,
        },
      );

      if (publishError) {
        console.error("Could not publish question:", publishError);
        setPublishFeedback({
          id: question.id,
          type: "error",
          message: publishError.message || "Could not publish the question.",
        });
        return;
      }

      setQuestions((current) =>
        current.map((item) =>
          item.id === question.id ? { ...item, status: "published" } : item,
        ),
      );
      setPublishFeedback({
        id: question.id,
        type: "success",
        message: "Question published.",
      });
    } catch (exception) {
      console.error("Could not confirm publication:", exception);
      setPublishFeedback({
        id: question.id,
        type: "error",
        message:
          "Could not confirm publication. Refresh the question bank before retrying.",
      });
    } finally {
      setPublishingId(null);
    }
  }

  if (loading) return <AppLoading message="Loading questions..." />;

  if (loadError) {
    return (
      <div className="admin-dashboard">
        <section className="admin-section">
          <h2>Questions</h2>
          <p className="admin-message error">{loadError}</p>
          <button
            type="button"
            className="admin-secondary-action"
            onClick={() => loadQuestions(page)}
          >
            Try again
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="admin-dashboard">
      <section className="admin-page-heading">
        <div>
          <p className="admin-kicker">CONTENT</p>
          <h1>Questions</h1>
          <p>Build the question bank for lessons and the Daily Challenge.</p>
        </div>
      </section>

      <section className="admin-section">
        <div className="admin-section-heading">
          <div>
            <p className="admin-kicker">
              {readOnly
                ? "LIVE QUESTION"
                : editingId
                  ? "EDIT QUESTION"
                  : "NEW QUESTION"}
            </p>
            <h2>
              {readOnly
                ? "View question"
                : editingId
                  ? "Update question"
                  : "Add question"}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              className="admin-text-button"
              onClick={resetForm}
              disabled={saving || answersBusy}
            >
              {readOnly ? "Close" : "Cancel editing"}
            </button>
          )}
        </div>

        <form className="admin-form" onSubmit={handleSubmit}>
          <p className="admin-list-description">
            {readOnly
              ? "Published questions remain read-only to protect live quizzes and Daily Challenges."
              : "Create a draft, save its answers, then close the editor and publish it from the question bank."}
          </p>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label htmlFor="question-type">Question type</label>
              <select
                id="question-type"
                value={form.question_type}
                onChange={(event) =>
                  changeField("question_type", event.target.value)
                }
                disabled={!!editingId || saving}
                required
              >
                {QUESTION_TYPES.filter(
                  ([value]) =>
                    SUPPORTED_TYPES.includes(value) ||
                    (editingId && value === form.question_type),
                ).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                    {!SUPPORTED_TYPES.includes(value)
                      ? " (future version)"
                      : ""}
                  </option>
                ))}
              </select>
              {editingId ? (
                <small>Type is fixed after creation.</small>
              ) : (
                <small>
                  Both types can include an optional question image.
                </small>
              )}
            </div>
            <div className="admin-field">
              <label htmlFor="question-status">Status</label>
              <select
                id="question-status"
                value={form.status}
                onChange={(event) => changeField("status", event.target.value)}
                disabled={readOnly || saving}
              >
                <option value="draft">Draft</option>
                <option value="published" disabled>
                  Published
                </option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="admin-field">
            <label htmlFor="question-prompt">Question prompt</label>
            <textarea
              id="question-prompt"
              value={form.prompt}
              onChange={(event) => changeField("prompt", event.target.value)}
              placeholder="Enter the question learners will see"
              rows={4}
              required
              disabled={readOnly || saving}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="question-explanation">Answer explanation</label>
            <textarea
              id="question-explanation"
              value={form.explanation}
              onChange={(event) =>
                changeField("explanation", event.target.value)
              }
              placeholder="Explain why the correct answer is correct"
              rows={5}
              disabled={readOnly || saving}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="question-daily">
              <input
                id="question-daily"
                type="checkbox"
                checked={form.daily_eligible}
                onChange={(event) =>
                  changeField("daily_eligible", event.target.checked)
                }
                disabled={readOnly || saving}
                style={{ width: "auto", minHeight: 0, marginRight: "8px" }}
              />
              Eligible for the Daily Challenge
            </label>
            <small>
              Eligible questions may enter the Daily Challenge pool once
              published. Leave this unchecked for test questions.
            </small>
          </div>

          {readOnly ? (
            <div className="admin-image-uploader">
              <div className="admin-image-uploader-heading">
                <label>Question image</label>
                <p>
                  {editingQuestion.image_url
                    ? "Image attached."
                    : "No image attached."}
                </p>
              </div>
              {editingQuestion.image_url && (
                <img
                  src={editingQuestion.image_url}
                  alt="Question image preview"
                  style={{
                    display: "block",
                    maxWidth: "100%",
                    maxHeight: 220,
                    objectFit: "contain",
                  }}
                />
              )}
            </div>
          ) : editingId ? (
            <ContentImageUploader
              key={editingId}
              itemId={editingId}
              folder="questions"
              currentImageUrl={editingQuestion.image_url ?? null}
              onImageChange={handleImageChange}
            />
          ) : (
            <div className="admin-image-uploader">
              <div className="admin-image-uploader-heading">
                <label>Question image</label>
                <p>
                  Create the question first, then edit it to upload its image.
                </p>
              </div>
            </div>
          )}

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

          {!readOnly && (
            <button
              type="submit"
              className="admin-primary-action"
              disabled={saving || answersBusy || !!publishingId || deleting}
            >
              {saving
                ? "Saving..."
                : editingId
                  ? "Save changes"
                  : "Create question"}
            </button>
          )}
        </form>
      </section>

      {editingQuestion && (
        <QuestionAnswersEditor
          key={editingQuestion.id}
          question={editingQuestion}
          onBusyChange={setAnswersBusy}
          parentBusy={saving || !!publishingId || deleting}
        />
      )}

      <section className="admin-section">
        <div className="admin-section-heading">
          <div>
            <p className="admin-kicker">EXISTING CONTENT</p>
            <h2>Question bank</h2>
          </div>
          <p>
            {total} {total === 1 ? "question" : "questions"}
          </p>
        </div>

        {editingId && (
          <p className="admin-list-description">
            Finish saving your work and close the editor before publishing a
            question.
          </p>
        )}
        <ContentDeleteNotice deletion={deletion} editing={!!editingId} />

        {questions.length === 0 ? (
          <div className="admin-empty-state">
            <h3>No questions on this page</h3>
            <p>
              {total === 0
                ? "Create your first question using the form above."
                : "Return to a previous page."}
            </p>
          </div>
        ) : (
          <div className="admin-list">
            {questions.map((question) => (
              <article className="admin-list-item" key={question.id}>
                <div className="admin-list-main">
                  <div className="admin-list-title-row">
                    <h3 style={{ overflowWrap: "anywhere" }}>
                      {question.prompt}
                    </h3>
                    <span className={`admin-status-badge ${question.status}`}>
                      {question.status}
                    </span>
                  </div>
                  <p className="admin-list-slug">
                    {getTypeLabel(question.question_type)}
                    {!SUPPORTED_TYPES.includes(question.question_type)
                      ? " · Future version"
                      : ""}
                  </p>
                  {publishFeedback?.id === question.id && (
                    <p
                      className={`admin-message ${publishFeedback.type}`}
                      role={
                        publishFeedback.type === "error" ? "alert" : "status"
                      }
                    >
                      {publishFeedback.message}
                    </p>
                  )}
                </div>
                <div className="admin-list-meta">
                  <span>
                    {question.daily_eligible
                      ? "Daily eligible"
                      : "Not Daily eligible"}
                  </span>
                  <span>{question.image_url ? "Image added" : "No image"}</span>
                  <button
                    type="button"
                    className="admin-secondary-action"
                    onClick={() => handleEdit(question)}
                    disabled={
                      saving || answersBusy || !!publishingId || deleting
                    }
                  >
                    {EDITABLE_STATUSES.includes(question.status)
                      ? "Edit"
                      : "View"}
                  </button>
                  {question.status === "draft" &&
                    SUPPORTED_TYPES.includes(question.question_type) && (
                      <button
                        type="button"
                        className="admin-primary-action"
                        onClick={() => handlePublish(question)}
                        disabled={
                          saving ||
                          answersBusy ||
                          !!publishingId ||
                          !!editingId ||
                          deleting
                        }
                      >
                        {publishingId === question.id
                          ? "Publishing..."
                          : "Publish"}
                      </button>
                    )}
                  <ContentDeleteAction
                    deletion={deletion}
                    item={question}
                    disabled={
                      saving || answersBusy || !!publishingId || !!editingId
                    }
                    onDeleted={async () => {
                      if (questions.length === 1 && page > 0) {
                        setPage((current) => current - 1);
                      } else {
                        await loadQuestions(page);
                      }
                    }}
                  />
                </div>
              </article>
            ))}
          </div>
        )}

        {(total > PAGE_SIZE || page > 0) && (
          <div className="admin-section-heading" style={{ marginTop: 20 }}>
            <button
              type="button"
              className="admin-secondary-action"
              disabled={
                page === 0 ||
                saving ||
                answersBusy ||
                !!publishingId ||
                deleting
              }
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>
            <p>
              Page {page + 1} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}
            </p>
            <button
              type="button"
              className="admin-secondary-action"
              disabled={
                (page + 1) * PAGE_SIZE >= total ||
                saving ||
                answersBusy ||
                !!publishingId ||
                deleting
              }
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
