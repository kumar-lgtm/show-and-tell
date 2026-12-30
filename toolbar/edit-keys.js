/**
 * What a key does in a line of page text being edited in place (Edit text).
 *
 * A browser's own answers are wrong for a line of copy in two places:
 *   - Enter breaks the line, so a headline grows a blank line and the edit goes
 *     to the agent with a newline nobody meant. Here Enter is "done", as it is
 *     in a comment; Shift+Enter still breaks the line.
 *   - Space inside a <button> (or a <summary>) is the key that presses it, so
 *     no space is typed: "Try Starter free" was saved as "TryStarterfree".
 *
 * @returns {'commit'|'space'|null}  null: the browser's default is right
 */
export function editKey(e, node) {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === "Enter") return e.shiftKey ? null : "commit";
  if (e.key === " " || e.code === "Space") return pressable(node) ? "space" : null;
  return null;
}

/** Inside something Space would press instead of type into. */
export const pressable = (node) => !!node?.closest?.('button, summary, [role="button"]');
