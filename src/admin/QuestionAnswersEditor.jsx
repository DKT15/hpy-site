import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabase";

const SUPPORTED_TYPES = ["multiple_choice", "true_false"];
const MAX_OPTIONS = 6;

function makeOption(answerText = "") {
  return {
    id: null,
    key: crypto.randomUUID(),
    answer_text: answerText,
    is_correct: false,
  };
}

function initialiseOptions(data, type) {
  const saved = data.map((option) => ({ ...option, key: option.id }));
  if (saved.length) return saved;
  return type === "true_false"
    ? [makeOption("True"), makeOption("False")]
    : Array.from({ length: 4 }, () => makeOption());
}

export default function QuestionAnswersEditor({
  question,
  onBusyChange,
  parentBusy,
}) {
  const { id, question_type: type, status } = question;
  const supported = SUPPORTED_TYPES.includes(type);
  const editable = supported && status === "draft";
  const trueFalse = type === "true_false";
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadAnswers() {
      setLoading(true);
      setLoadFailed(false);
      setError("");
      const { data, error: queryError } = await supabase
        .from("answer_options")
        .select("id, answer_text, is_correct, sort_order")
        .eq("question_id", id)
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });
      if (!active) return;
      if (queryError) {
        console.error("Could not load answers:", queryError);
        setError("Could not load answers. Please retry before editing.");
        setLoadFailed(true);
      } else {
        setOptions(
          editable
            ? initialiseOptions(data ?? [], type)
            : (data ?? []).map((option) => ({ ...option, key: option.id })),
        );
        setDirty(false);
      }
      setLoading(false);
    }
    loadAnswers();
    return () => {
      active = false;
    };
  }, [id, type, editable, reload]);

  function changeOptions(next) {
    setOptions(next);
    setDirty(true);
    setError("");
    setMessage("");
  }

  function moveOption(index, direction) {
    const next = [...options];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    changeOptions(next);
  }

  async function saveAnswers() {
    if (!editable || loading || loadFailed || saving || parentBusy) return;
    setError("");
    setMessage("");
    const payload = options.map(
      ({ id: optionId, answer_text, is_correct }) => ({
        id: optionId,
        answer_text: answer_text.trim(),
        is_correct,
      }),
    );
    if (payload.length < 2 || payload.length > MAX_OPTIONS) {
      setError("Provide between 2 and 6 answers.");
      return;
    }
    if (payload.some((option) => !option.answer_text)) {
      setError("Fill in every answer or remove unused options.");
      return;
    }
    if (
      new Set(payload.map((option) => option.answer_text.toLowerCase()))
        .size !== payload.length
    ) {
      setError("Answer text must be unique.");
      return;
    }
    if (payload.filter((option) => option.is_correct).length !== 1) {
      setError("Select exactly one correct answer.");
      return;
    }
    if (
      trueFalse &&
      (payload.length !== 2 ||
        payload[0].answer_text !== "True" ||
        payload[1].answer_text !== "False")
    ) {
      setError(
        "True / false must contain True followed by False. Existing malformed answers need review.",
      );
      return;
    }
    setSaving(true);
    onBusyChange(true);
    try {
      const { error: saveError } = await supabase.rpc(
        "admin_save_draft_answer_options",
        {
          p_question_id: id,
          p_options: payload,
        },
      );
      if (saveError) {
        console.error("Could not save answers:", saveError);
        setError(saveError.message || "Could not save answers.");
        return;
      }
      setDirty(false);
      setMessage("Answers saved.");
      setLoading(true);
      setReload((current) => current + 1);
    } catch (exception) {
      console.error("Could not save answers:", exception);
      setError(
        "Could not confirm the save. Reload the question before trying again.",
      );
      setLoadFailed(true);
    } finally {
      setSaving(false);
      onBusyChange(false);
    }
  }

  return (
    <section className="admin-section">
      <div className="admin-section-heading">
        <div>
          <p className="admin-kicker">QUESTION ANSWERS</p>
          <h2>Answer options</h2>
          <p>{question.prompt}</p>
        </div>
      </div>
      <div className="admin-form">
        {!supported ? (
          <p>
            Answer editing for this question type will be added in a later
            stage.
          </p>
        ) : !editable ? (
          <p>
            Answers are read-only. Only unused draft questions can be edited at
            this stage.
          </p>
        ) : (
          <p>
            Choose one correct answer. Save answers here separately from
            question details. Only unused, unassigned drafts can be changed.
          </p>
        )}
        {loading ? (
          <p>Loading answers...</p>
        ) : loadFailed ? (
          <button
            type="button"
            className="admin-secondary-action"
            onClick={() => setReload((current) => current + 1)}
          >
            Reload answers
          </button>
        ) : (
          <>
            {options.length === 0 && <p>No saved answer options.</p>}
            {options.map((option, index) => (
              <div
                className="admin-field"
                key={option.key}
                style={{
                  border: "1px solid rgba(6, 31, 49, 0.12)",
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <label htmlFor={`answer-${option.key}`}>
                  Answer {index + 1}
                </label>
                <input
                  id={`answer-${option.key}`}
                  type="text"
                  value={option.answer_text}
                  disabled={!editable || trueFalse || saving || parentBusy}
                  onChange={(event) =>
                    changeOptions(
                      options.map((item) =>
                        item.key === option.key
                          ? { ...item, answer_text: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
                <label
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="radio"
                    name={`correct-${id}`}
                    checked={option.is_correct}
                    disabled={!editable || saving || parentBusy}
                    onChange={() =>
                      changeOptions(
                        options.map((item) => ({
                          ...item,
                          is_correct: item.key === option.key,
                        })),
                      )
                    }
                    style={{ width: "auto", minHeight: 0, margin: 0 }}
                  />
                  Correct answer
                </label>
                {editable && !trueFalse && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button
                      type="button"
                      className="admin-secondary-action"
                      disabled={saving || parentBusy || index === 0}
                      onClick={() => moveOption(index, -1)}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className="admin-secondary-action"
                      disabled={
                        saving || parentBusy || index === options.length - 1
                      }
                      onClick={() => moveOption(index, 1)}
                    >
                      Move down
                    </button>
                    <button
                      type="button"
                      className="admin-secondary-action"
                      disabled={saving || parentBusy || options.length <= 2}
                      onClick={() =>
                        changeOptions(
                          options.filter((item) => item.key !== option.key),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
            {editable && (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                {!trueFalse && (
                  <button
                    type="button"
                    className="admin-secondary-action"
                    disabled={
                      saving || parentBusy || options.length >= MAX_OPTIONS
                    }
                    onClick={() => changeOptions([...options, makeOption()])}
                  >
                    Add answer
                  </button>
                )}
                <button
                  type="button"
                  className="admin-primary-action"
                  disabled={saving || parentBusy || !dirty}
                  onClick={saveAnswers}
                >
                  {saving ? "Saving answers..." : "Save answers"}
                </button>
                {dirty && <small>Unsaved answer changes</small>}
              </div>
            )}
          </>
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
      </div>
    </section>
  );
}

QuestionAnswersEditor.propTypes = {
  question: PropTypes.shape({
    id: PropTypes.string.isRequired,
    question_type: PropTypes.string.isRequired,
    status: PropTypes.string.isRequired,
    prompt: PropTypes.string.isRequired,
  }).isRequired,
  onBusyChange: PropTypes.func.isRequired,
  parentBusy: PropTypes.bool.isRequired,
};
