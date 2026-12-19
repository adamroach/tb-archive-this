// "Create filter from message" (port of Archive This 1.x filter.js findBestCandidate/guessFolder): picks the
// mailing-list header (else From), trims the value to its <…> part, and guesses a destination folder whose path
// ends in the list name. Pure: the caller supplies headers and the folder list.

const CANDIDATES = [
  "List-Id", "MailingList", "Mailing-List", "X-ML-Name", "X-List", "X-List-Name", "X-MailingList", "X-ReviewGroup",
];

/** "Foo <foo.example.com>" → "foo.example.com"; values without <…> are returned trimmed. */
export function trimToAngleBrackets(value) {
  const m = /<([^>]*)>/.exec(value);
  return (m ? m[1] : value).trim();
}

/**
 * @param {object} headers - lowercase header name → array of decoded values (messages.getFull().headers)
 * @param {string} author - fallback From value
 * @returns {{field: string, value: string}}
 */
export function pickCondition(headers, author) {
  for (const name of CANDIDATES) {
    const value = headers[name.toLowerCase()]?.[0];
    if (value?.trim()) {
      return { field: name, value: trimToAngleBrackets(value) };
    }
  }
  return { field: "from", value: trimToAngleBrackets(author ?? "") };
}

/** The name to look for: local part of "a@b", else first label of "a.b.c", else the whole value. */
export function folderGuess(value) {
  const name = value.includes("@") ? value.split("@")[0] : value.split(".")[0] || value;
  return name.trim();
}

/**
 * First folder whose path ends in "/<guess>" (case-insensitive; non-alphanumerics in the guess match any
 * character, as in 1.x), preferring the message's own account.
 * @param {Array<{id, accountId, path}>} folders
 */
export function guessFolder(folders, value, accountId) {
  const guess = folderGuess(value);
  if (!guess) {
    return null;
  }
  const pattern = guess.replace(/[^a-z0-9]/gi, ".");
  const re = new RegExp(`/${pattern}$`, "i");
  const hits = folders.filter(f => re.test(f.path));
  return hits.find(f => f.accountId == accountId) ?? hits[0] ?? null;
}

/** Prefill for messageFilters.openEditor. */
export function suggestFilter({ headers, author, accountId, folders, nameFor }) {
  const condition = pickCondition(headers, author);
  const folder = guessFolder(folders, condition.value, accountId);
  return {
    name: nameFor(condition.field, condition.value, folder?.name),
    matchAll: true,
    conditions: [{ ...condition, operator: "contains" }],
    actions: folder ? [{ type: "move", folderId: folder.id }] : [],
    triggers: ["manual"],
  };
}
