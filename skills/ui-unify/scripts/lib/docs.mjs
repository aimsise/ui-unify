// Reading and changing the workspace documents (decisions.json, feedback.json, ...).
import path from 'node:path';
import { emptyDecisions, emptyFeedback, readJson, writeJson } from './common.mjs';

export const DOCS = {
  decisions: { file: 'decisions.json', empty: emptyDecisions },
  feedback: { file: 'feedback.json', empty: emptyFeedback },
};

export async function readDoc(root, name) {
  const spec = DOCS[name];
  return readJson(path.join(root, spec.file), spec.empty());
}

/**
 * Change a document the review pages also write. The revision goes up by one,
 * which is how an open page learns that its copy is out of date.
 */
export async function updateDoc(root, name, mutate) {
  const doc = await readDoc(root, name);
  const result = await mutate(doc);
  doc.revision = (Number.isInteger(doc.revision) ? doc.revision : 0) + 1;
  await writeJson(path.join(root, DOCS[name].file), doc);
  return result;
}

/**
 * Put decided items back to "undecided" because something about them changed.
 * The old decision is kept under `needsReview` so the page can show what it was.
 * Returns the IDs that actually had a decision.
 */
export async function resetDecisions(root, ids, reason) {
  if (!ids.length) return [];
  return updateDoc(root, 'decisions', (doc) => {
    const reset = [];
    doc.needsReview ||= {};
    for (const id of ids) {
      const previous = doc.items?.[id];
      if (!previous || !previous.action) continue;
      doc.needsReview[id] = { reason, previous };
      doc.items[id] = { ...previous, action: null };
      reset.push(id);
    }
    return reset;
  });
}
