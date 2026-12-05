import React, { useEffect, useState } from "react";
import { FaEdit, FaPlus, FaSave, FaStickyNote, FaTrash } from "react-icons/fa";
import { enqueueChange } from "../../utils/syncQueue";
import { MathContent } from "../Math/MathRuntime";

const STORAGE_KEY = "gate_qa_user_notes";

const normalizeNote = (value) => {
  if (typeof value === "string") {
    return { text: value, updatedAt: "" };
  }
  if (value && typeof value === "object") {
    return {
      text: String(value.text || ""),
      updatedAt: String(value.updatedAt || ""),
    };
  }
  return { text: "", updatedAt: "" };
};

const readAllNotes = () => {
  try {
    if (typeof window === "undefined") {
      return {};
    }
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const parseTimestampMs = (value) => {
  if (!value) return NaN;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : NaN;
};

const pickPreferredNote = (candidate, current) => {
  const candidateText = candidate.text.trim();
  if (!candidateText) return current;
  if (!current || !current.text.trim()) return candidate;

  const candidateMs = parseTimestampMs(candidate.updatedAt);
  const currentMs = parseTimestampMs(current.updatedAt);
  const candidateHasTime = Number.isFinite(candidateMs);
  const currentHasTime = Number.isFinite(currentMs);

  if (candidateHasTime && currentHasTime && candidateMs !== currentMs) {
    return candidateMs > currentMs ? candidate : current;
  }
  if (candidateHasTime !== currentHasTime) {
    return candidateHasTime ? candidate : current;
  }
  return candidateText.length > current.text.trim().length ? candidate : current;
};

const resolveBestNoteForKeys = (allNotes, keys) => {
  let best = null;
  for (const key of keys) {
    const normalized = normalizeNote(allNotes[key]);
    if (normalized.text.trim()) {
      best = pickPreferredNote(normalized, best);
    }
  }
  return best || { text: "", updatedAt: "" };
};

const writeAllNotes = (notes) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Notes are a local convenience; keep the question page usable if storage fails.
  }
};

function QuestionNotes({
  storageKey,
  aliasStorageKeys = [],
  isEditing: externalIsEditing,
  setIsEditing: setExternalIsEditing,
  onHasNoteChange,
}) {
  const [note, setNote] = useState("");
  const [internalIsEditing, setInternalIsEditing] = useState(false);
  const [hasNote, setHasNote] = useState(false);

  const isEditing = externalIsEditing !== undefined ? externalIsEditing : internalIsEditing;
  const setIsEditing = (val) => {
    if (setExternalIsEditing) {
      setExternalIsEditing(val);
    } else {
      setInternalIsEditing(val);
    }
  };

  const lookupKeysString = Array.from(
    new Set(
      [storageKey, ...(Array.isArray(aliasStorageKeys) ? aliasStorageKeys : [])]
        .map((key) => String(key || "").trim())
        .filter(Boolean)
    )
  ).join("\n");

  useEffect(() => {
    if (!storageKey) {
      setNote("");
      setHasNote(false);
      onHasNoteChange?.(false);
      setIsEditing(false);
      return;
    }

    const keys = lookupKeysString ? lookupKeysString.split("\n") : [storageKey];
    const existingNote = resolveBestNoteForKeys(readAllNotes(), keys);
    const noteExists = Boolean(existingNote.text);
    setNote(existingNote.text);
    setHasNote(noteExists);
    onHasNoteChange?.(noteExists);
    setIsEditing(false);
  }, [storageKey, lookupKeysString]);

  const saveNote = () => {
    const notes = readAllNotes();
    const trimmedNote = note.trim();

    if (trimmedNote) {
      notes[storageKey] = {
        text: trimmedNote,
        updatedAt: new Date().toISOString(),
      };
      setHasNote(true);
      onHasNoteChange?.(true);
    } else {
      delete notes[storageKey];
      setHasNote(false);
      onHasNoteChange?.(false);
    }

    writeAllNotes(notes);
    enqueueChange("NOTE", { questionUid: storageKey, text: trimmedNote, updatedAt: new Date().toISOString() });
    setNote(trimmedNote);
    setIsEditing(false);
  };

  const deleteNote = () => {
    if (!window.confirm("Are you sure you want to delete this note?")) {
      return;
    }

    const notes = readAllNotes();
    delete notes[storageKey];
    writeAllNotes(notes);
    enqueueChange("NOTE", { questionUid: storageKey, text: "", deleted: true, updatedAt: new Date().toISOString() });
    setNote("");
    setHasNote(false);
    onHasNoteChange?.(false);
    setIsEditing(false);
  };

  if (!storageKey) {
    return null;
  }

  if (!hasNote && !isEditing) {
    return (
      <div className="mt-4 hidden md:block">
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2.5 text-sm font-semibold text-[color:var(--color-text-muted)] transition hover:border-[color:var(--color-primary)] hover:text-[color:var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary)]"
        >
          <FaPlus /> Add Personal Note
        </button>
      </div>
    );
  }

  return (
    <div id="question-notes-section" className="mt-4 overflow-hidden rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-center justify-between border-b border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-4 py-3">
        <div className="flex items-center gap-2 text-[color:var(--color-text)]">
          <FaStickyNote className="text-[color:var(--color-primary)]" />
          <h3 className="text-sm font-bold tracking-wide">Personal Note</h3>
        </div>

        {!isEditing && hasNote && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="text-[color:var(--color-text-muted)] transition hover:text-[color:var(--color-primary)]"
              title="Edit note"
            >
              <FaEdit />
            </button>
            <button
              type="button"
              onClick={deleteNote}
              className="text-[color:var(--color-text-muted)] transition hover:text-rose-500"
              title="Delete note"
            >
              <FaTrash />
            </button>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-5">
        {isEditing ? (
          <div>
            <textarea
              className="w-full resize-y rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3 text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] transition focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary)]"
              rows={4}
              placeholder="Add your personal notes, formulas, or explanations here (supports LaTeX e.g. $O(n \log n)$)..."
              value={note}
              onChange={(event) => setNote(event.target.value)}
              autoFocus
            />
            <div className="mt-3 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!hasNote) {
                    setNote("");
                  }
                  setIsEditing(false);
                }}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-[color:var(--color-text-muted)] transition hover:bg-[color:var(--color-surface-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveNote}
                className="inline-flex items-center gap-2 rounded-lg bg-[color:var(--color-primary)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)]"
              >
                <FaSave /> Save Note
              </button>
            </div>
          </div>
        ) : (
          <MathContent key={note} as="div" dynamic={false} className="prose prose-sm max-w-none dark:prose-invert text-[color:var(--color-text)]">
            <p className="whitespace-pre-wrap">{note}</p>
          </MathContent>
        )}
      </div>
    </div>
  );
}

export default React.memo(QuestionNotes);
