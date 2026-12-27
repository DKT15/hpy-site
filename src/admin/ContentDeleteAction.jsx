import { useRef, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabase";

const CONFIRM_DETAILS = {
  topic: "The topic must have no attached courses.",
  course: "The course must have no attached lessons.",
  lesson:
    "Only this unused lesson and its question assignments will be removed. Questions will remain in the bank.",
  question:
    "The question and its saved answers will be removed only if it is unassigned and has no attempt history.",
};

function canDelete(contentType, status) {
  return contentType === "question" || ["draft", "archived"].includes(status);
}

// eslint-disable-next-line react-refresh/only-export-components
export function useContentDeletion(contentType) {
  const busyRef = useRef(false);
  const [deletingId, setDeletingId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  async function deleteItem(item, onDeleted) {
    if (busyRef.current || !item?.id || !canDelete(contentType, item.status))
      return;
    const label = item.name ?? item.prompt ?? "this item";
    if (
      !window.confirm(
        `Permanently delete the ${contentType} “${label}”?\n\n${CONFIRM_DETAILS[contentType]}\n\nThis cannot be undone.`,
      )
    )
      return;

    busyRef.current = true;
    setDeletingId(item.id);
    setFeedback(null);
    let completed = false;
    try {
      const { error } = await supabase.rpc("admin_delete_content", {
        p_content_type: contentType,
        p_content_id: item.id,
      });
      if (error) {
        console.error("Could not delete content:", error);
        const message =
          error.code === "P1302"
            ? error.message || "This item cannot be deleted."
            : error.code === "23503"
              ? "This item still has related records and cannot be deleted."
              : error.code === "42501"
                ? "Admin access is required."
                : "Could not delete this item. Refresh and try again.";
        setFeedback({ id: item.id, type: "error", message });
        return;
      }
      completed = true;
      await onDeleted(item.id);
      setFeedback({
        id: item.id,
        type: "success",
        message: `${contentType.charAt(0).toUpperCase() + contentType.slice(1)} permanently deleted.`,
      });
    } catch (error) {
      console.error("Could not confirm content deletion:", error);
      setFeedback({
        id: item.id,
        type: completed ? "success" : "error",
        message: completed
          ? "Item deleted. Refresh the list to see the latest content."
          : "Could not confirm deletion. Refresh the list before retrying.",
      });
    } finally {
      busyRef.current = false;
      setDeletingId(null);
    }
  }

  return { contentType, deletingId, feedback, deleteItem };
}

export function ContentDeleteNotice({ deletion, editing }) {
  return (
    <>
      <p className="admin-list-description">
        {deletion.contentType === "question"
          ? "Only unassigned questions without attempt history can be permanently deleted."
          : "Archive published content before deleting it. Attached content and learner history are protected."}
        {editing ? " Close the editor before deleting." : ""}
      </p>
      {deletion.feedback?.type === "success" && (
        <p className="admin-message success" role="status">
          {deletion.feedback.message}
        </p>
      )}
    </>
  );
}

export function ContentDeleteAction({ deletion, item, disabled, onDeleted }) {
  if (!canDelete(deletion.contentType, item.status)) return null;
  const isDeleting = deletion.deletingId === item.id;
  const error =
    deletion.feedback?.id === item.id && deletion.feedback.type === "error"
      ? deletion.feedback.message
      : null;

  return (
    <>
      <button
        type="button"
        className="admin-secondary-action"
        style={{ color: "#873f37" }}
        disabled={disabled || !!deletion.deletingId}
        onClick={() => {
          if (!disabled && !deletion.deletingId)
            deletion.deleteItem(item, onDeleted);
        }}
        aria-label={`Delete ${deletion.contentType}: ${item.name ?? item.prompt ?? ""}`}
      >
        {isDeleting ? "Deleting..." : "Delete"}
      </button>
      {error && (
        <p
          className="admin-message error"
          role="alert"
          style={{ maxWidth: 260, overflowWrap: "anywhere" }}
        >
          {error}
        </p>
      )}
    </>
  );
}

ContentDeleteNotice.propTypes = {
  deletion: PropTypes.object.isRequired,
  editing: PropTypes.bool,
};

ContentDeleteAction.propTypes = {
  deletion: PropTypes.object.isRequired,
  item: PropTypes.object.isRequired,
  disabled: PropTypes.bool,
  onDeleted: PropTypes.func.isRequired,
};
