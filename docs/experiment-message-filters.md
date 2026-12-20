# Experiment proposal: `messageFilters`: run the user's filters on chosen messages, and hand filter creation to Thunderbird's UI

- **Status:** upstream proposal. The add-on ships a smaller version: `addon/experiments/messageFilters/`
- **Examined:** Thunderbird 148.0.1 `omni.ja`, and `thunderbird-desktop` `main` (164.0a1, Dec 2026),
  `mailnews/search/`. API docs: release MV3 (TB 161).
- **Verified by testing:** TB 148 on macOS, through Marionette with a throwaway profile. Details in
  [builtin-filters.md](../.context/builtin-filters.md).
- Related request: [bug 1590025](https://bugzilla.mozilla.org/show_bug.cgi?id=1590025) "[API Request] Filtering API" (open).

---

## Summary for the Thunderbird team

**Problem.** Message Filters are Thunderbird's rule system. An add-on can't use them:

1. **It can't run them.** No API runs filters on a set of messages. The only indirect route is
   `messages.archive()`, which runs Archiving-trigger filters but archives every message no filter moves.
2. **It can't find out what they would do.** No API reports which filter, if any, matches a message.
3. **It can't help the user write one.** No API opens the Filter Editor, prefilled or not, or the Message Filters
   dialog.

So add-ons that triage mail, such as "file this message where it belongs" tools, Gmail-style workflows and
mailing-list helpers, each ship a **private rule engine** with its own editor and storage. Users end up keeping two
rule sets that can't see each other.

A Thunderbird bug makes on-demand filtering unreliable even inside Thunderbird. "Run Filters on Selected Messages"
and archive-time filters pass no raw headers. As a result **custom-header terms (List-Id, X-Mailing-List, …) never
match** unless the user has added the header to `mailnews.customDBHeaders` before the mail arrived
([bug 622307](https://bugzilla.mozilla.org/show_bug.cgi?id=622307), reproduced on TB 148). Mailing-list filing is
the most common reason to run filters by hand.

**Proposal.** A small namespace that reuses the existing filter engine and dialogs, and stores no filters of its own:

- `messageFilters.apply(messageIds, options)`
  - Runs the filters of each message's own account for a given trigger (default: manual), exactly as Thunderbird
    would, with raw headers supplied.
  - Returns, per message, which filter matched and what it did.
  - `dryRun: true` evaluates only.
- `messageFilters.openEditor(accountId, prefill)`
  - Opens Thunderbird's Filter Editor for that account, prefilled with suggested conditions and actions.
  - Resolves with whether the user saved it.
  - The add-on never writes a filter without the user's confirmation.
- `messageFilters.openFilterList(accountId)` opens the Message Filters dialog.

**Why it is general.**
- Any add-on that offers "file this", "clean up this folder" or "what rule handles this?" can be built on the
  user's real filters instead of a parallel engine.
- `dryRun` supports previews such as "will be moved to Lists/tb-dev by 'TB dev list'", rule debugging, and
  "suggest a filter when none matches" flows.
- `openEditor` covers every "create a filter from this message / list / sender" feature, with the user staying in
  control. TB's own *Create Filter From Message* can prefill only an address.
- It doesn't expose or change how filters are stored, so the API survives filter-storage refactors. A full
  read/write API, as bug 1590025 asks for, can come later. This is the smallest piece that is useful on its own.

**Why existing APIs don't suffice.**
- No filter namespace exists in the MV3 API.
- `messages.archive()` triggers only Archiving filters, always archives unmatched messages, reports nothing, and
  has the List-Id bug above.
- `messages.move` and `query` let an add-on build its own engine, but not use the user's.
- Chrome commands (`cmd_applyFiltersToSelection`, `MsgFilters()`) are unreachable without chrome access. The
  former also uses a single account's filter list for a mixed selection.

---

## Evidence

| Claim | Source / test |
|---|---|
| No filter API | Release MV3 docs (TB 161) namespace list; bug 1590025 open. |
| `messages.archive` runs Archiving filters, then archives the rest | `ext-messages.js` `archive()` → `MessageArchiver.sys.mjs` `filterBatch()` (`applyFilters(nsMsgFilterType.Archive, …)`) / `continueBatch()`. **Tested** with a temporary add-on. |
| Selection and archive runs drop custom-header matches | `mailCommon.js` `cmd_applyFiltersToSelection` and `MessageArchiver` pass no raw headers. `nsMsgSearchTerm::MatchArbitraryHeader` then sees only `msgHdr.getStringProperty(header)`, because `nsMsgBodyHandler` in filtering mode reads only the supplied headers. **Tested**: List-Id filter ignored. It matched once `mailnews.customDBHeaders="list-id"` was set and a new message arrived. "Run Filters on Folder" (search path) matched. |
| A JS caller can supply headers | `nsIMsgFilter.MatchHdr(hdr, folder, db, headers)` is scriptable. **Tested** on TB 148: same message and List-Id filter, `MatchHdr(…, "")` → false, `MatchHdr(…, rawHeaderBlock)` → true. No `scope` needed for header terms. `main` also added `aRawHeaders` to `nsIMsgFilterService.applyFilters` (bug 2014905, Mar 2026). |
| First move wins | `nsMsgFilterAfterTheFact::ApplyFilter`: MoveToFolder / Delete / StopExecution add the message to `m_stopFiltering`. **Tested.** |
| Filter lists are per incoming server | `nsIMsgFolder.getFilterList()`; Filter Editor and `MsgFilters()` work on one account's list. |

## API definition

### schema.json
```json
[
  {
    "namespace": "messageFilters",
    "description": "Run the user's Thunderbird message filters on messages, and open Thunderbird's filter UI.",
    "types": [
      {
        "id": "FilterTrigger",
        "type": "string",
        "enum": ["manual", "archive"],
        "description": "Which filters take part: those enabled for 'Manually run' or for 'Archiving'."
      },
      {
        "id": "FilterCondition",
        "type": "object",
        "properties": {
          "field": {
            "type": "string",
            "description": "'from', 'to', 'cc', 'toOrCc', 'allAddresses', 'subject', or any other header name (custom header), e.g. 'List-Id'."
          },
          "operator": {
            "type": "string",
            "enum": ["contains", "doesntContain", "is", "isnt", "beginsWith", "endsWith"]
          },
          "value": { "type": "string" }
        }
      },
      {
        "id": "FilterAction",
        "type": "object",
        "properties": {
          "type": { "type": "string", "enum": ["move", "copy", "tag", "markRead", "markFlagged", "delete", "stop"] },
          "folderId": { "$ref": "folders.MailFolderId", "optional": true },
          "tag": { "type": "string", "optional": true }
        }
      },
      {
        "id": "FilterPrefill",
        "type": "object",
        "properties": {
          "name": { "type": "string", "optional": true },
          "matchAll": { "type": "boolean", "optional": true, "default": true },
          "conditions": { "type": "array", "items": { "$ref": "FilterCondition" }, "optional": true },
          "actions": { "type": "array", "items": { "$ref": "FilterAction" }, "optional": true },
          "triggers": {
            "type": "array",
            "items": { "type": "string", "enum": ["incoming", "manual", "archive", "afterJunk", "afterSending", "periodic"] },
            "optional": true,
            "description": "Initial 'Apply filter when' choices. Default: Thunderbird's default for new filters."
          }
        }
      },
      {
        "id": "FilterResult",
        "type": "object",
        "properties": {
          "messageId": { "type": "integer", "description": "Id of the message as passed in." },
          "matched": {
            "type": "array",
            "description": "Filters that matched, in execution order (later filters are not evaluated after a move, delete or stop).",
            "items": {
              "type": "object",
              "properties": {
                "name": { "type": "string" },
                "actions": { "type": "array", "items": { "$ref": "FilterAction" } }
              }
            }
          },
          "folderId": {
            "$ref": "folders.MailFolderId",
            "optional": true,
            "description": "Where the message is after the run (omitted for dryRun, or if it was deleted)."
          },
          "error": { "type": "string", "optional": true }
        }
      }
    ],
    "functions": [
      {
        "name": "apply",
        "type": "function",
        "async": true,
        "description": "Apply the filters of each message's account to the given messages, grouped by source folder. Raw headers are supplied, so custom-header conditions match.",
        "parameters": [
          { "name": "messageIds", "type": "array", "items": { "$ref": "messages.MessageId" } },
          {
            "name": "options",
            "type": "object",
            "optional": true,
            "properties": {
              "trigger": { "$ref": "FilterTrigger", "optional": true, "default": "manual" },
              "dryRun": { "type": "boolean", "optional": true, "default": false }
            }
          }
        ],
        "returns": { "type": "array", "items": { "$ref": "FilterResult" } }
      },
      {
        "name": "openEditor",
        "type": "function",
        "async": true,
        "description": "Open Thunderbird's Filter Editor for a new filter in the account's filter list, prefilled. Resolves when the dialog closes.",
        "parameters": [
          { "name": "accountId", "$ref": "accounts.MailAccountId" },
          { "name": "prefill", "$ref": "FilterPrefill", "optional": true }
        ],
        "returns": {
          "type": "object",
          "properties": {
            "saved": { "type": "boolean" },
            "name": { "type": "string", "optional": true }
          }
        }
      },
      {
        "name": "openFilterList",
        "type": "function",
        "async": true,
        "description": "Open (or focus) the Message Filters dialog, showing the account's filter list.",
        "parameters": [
          { "name": "accountId", "$ref": "accounts.MailAccountId", "optional": true }
        ]
      }
    ]
  }
]
```

### Semantics
- **`apply`**
  - Resolves message ids, groups the messages by source folder, and uses `folder.getFilterList()`, the same list
    Thunderbird itself would use.
  - Evaluates enabled filters whose type includes the trigger, in list order.
  - Execution is Thunderbird's: `nsIMsgFilterService.applyFilters()`, with raw headers where the build supports
    them. Where it doesn't (≤ TB 148), the Experiment matches with `MatchHdr(…, rawHeaders)` itself and then runs
    the matched filter's actions through the same service, or through the copy service for moves.
  - Unmatched messages are left alone, unlike `messages.archive()`.
  - The returned `folderId` lets the caller reselect unmatched messages, or follow moved ones.
  - Moved messages get new ids, as with `messages.move`.
  - With `dryRun`, it evaluates the same order and stop rules (move / delete / stop) and reports `matched`, but
    performs no actions.
- **`openEditor`**
  - Opens `FilterEditor.xhtml` modelessly with a new filter in `accountId`'s list, its terms and actions prefilled.
  - Custom-header fields are added to the editor's header list just as "Customize…" would add them.
  - Nothing is written unless the user presses OK.
- **`openFilterList`** opens the same dialog as Tools → Message Filters, with that account selected.

### Permissions
- `apply` needs `messagesRead`, plus `messagesMove` (and `messagesDelete` if any filter deletes) unless `dryRun`.
  The add-on causes the user's own filters to act; it can't define new actions.
- `dryRun` exposes filter names and actions for the given messages. Gate it on a new `messageFilters` permission,
  shown as "Read and run your message filters".
- `openEditor` / `openFilterList` are user-mediated UI. Gate them on `messageFilters` too.

### Security and abuse considerations
- No silent writes: filter creation always goes through the user confirming the editor.
- `apply` can't do anything a user-authored filter can't, and only for messages the add-on can already access.
- Rate and size: process in folder batches, as `MessageArchiver` does, and reject concurrent overlapping runs.

## Implementation sketch (parent, `ext-messageFilters.js`)
```js
// apply: group by folder, fetch raw headers, evaluate in order, then act.
const byFolder = groupBy(messageIds.map(id => messageManager.get(id)), h => h.folder);
for (const [folder, hdrs] of byFolder) {
  const list = folder.getFilterList();
  for (const hdr of hdrs) {
    const raw = await rawHeaderBlock(hdr);           // "Name: value\0Name: value\0", e.g. via MsgHdrToMimeMessage
    const matched = [];
    for (let i = 0; i < list.filterCount; i++) {
      const f = list.getFilterAt(i);
      if (!f.enabled || f.temporary || !(f.filterType & typeFor(trigger))) continue;
      if (!f.MatchHdr(hdr, folder, folder.msgDatabase, raw)) continue;   // tested on TB 148
      matched.push(describe(f));
      if (stopsProcessing(f)) break;                 // move / delete / stop
    }
    results.push({ hdr, matched });
  }
}
// Not dryRun: execute per filter with MailServices.filters.applyFilters(type, hdrsForFilter, [rawHeaders], folder, …)
// on builds with aRawHeaders, otherwise run the actions directly (copy service for move/copy, folder APIs for the rest).
```
- `openEditor`: `window.openDialog("chrome://messenger/content/FilterEditor.xhtml", "", "chrome,centerscreen,resizable",
  { filterList, filter: prefilledTempFilter, okCallback })`. The prefill is built with `createFilter`, `createTerm` and
  `createAction`. For custom headers, add the name to `mailnews.customHeaders` the same way `CustomHeaders.js` does.
- `openFilterList`: `MsgFilters(undefined, account.incomingServer.rootFolder)` in the most recent 3-pane window.

## How Archive This would use it
- **Run filters** (F2): `apply(selected)`. Results without `folderId` changes are the unmatched messages, which stay
  selected.
- **No match on a single message** (F3): `apply([id], {dryRun:true})`, and if empty, run the F5 flow.
- **Create filter from message** (F5): choose the list header or From and guess the folder (as in legacy), then
  `openEditor(accountId, {conditions:[{field:"List-Id", operator:"contains", value}], actions:[{type:"move", folderId}], triggers:["manual","incoming"]})`.
- **Manage rules** (F4): `openFilterList(accountId)` from the options page or the context menu.
- **No custom rule storage**, and no `customDBHeaders` setup for users.

## Open questions
- Should `apply` accept a filter list from another account, to give add-ons "global rules"? That is useful, but it
  departs from Thunderbird's per-account model, so it is left out.
- Should `openEditor` also support editing an existing filter, identified by list and index? That would need a
  stable filter identity, which Thunderbird lacks today. Filters are matched by name and position.
- Fixing bug 622307 in core (pass raw headers from `cmd_applyFiltersToSelection` and `MessageArchiver`) would also
  benefit users without add-ons. It is worth proposing independently.

## Implementation notes (addon/experiments/messageFilters, verified TB 148)
- Unsupported action types are reported as `type: "other"` and skipped with a warning.
- Optional schema arguments arrive as `null` (use `??=`). Errors are rethrown as `ExtensionError`.
- `openEditor` must wait for the dialog's `load` before listening for `unload`, because the initial about:blank
  unload fires first.
