# Replacing Archive This rules with Thunderbird's built-in Message Filters

Goal: drop the add-on's own rule engine (F1–F5 in [feature-inventory.md](feature-inventory.md)) and use
Tools → Message Filters instead. This file covers what the legacy engine does, what Thunderbird filters can do,
the gaps between them, and the options for bridging those gaps.

Evidence: TB 148.0.1 `omni.ja`, plus `thunderbird-desktop` `main` (C++ in `mailnews/search/`, Dec 2026, version
164.0a1). Behavior marked **(tested)** was run on TB 148 through the Marionette harness, with Local Folders and a
throwaway profile. Release MV3 API docs: TB 161.

## 1. What the legacy engine does

| # | Capability | Legacy detail |
|---|---|---|
| C1 | Scope | **One global ordered list**, applied to messages from any account. |
| C2 | Trigger | **On demand only**, on the selected messages (key, menu or context menu). Never on arrival. |
| C3 | Condition | Exactly one per rule: header + `is` / `contains` / `begins with`, case-insensitive. |
| C4 | Headers | `From`, `To`, `Cc`, `Subject`, `Message-ID`, any raw header (mainly **List-Id** and other list headers), and pseudo-headers `To or Cc`, `To/From`, `To/Cc/From/Bcc`. |
| C5 | Action | Move to one concrete folder. **The first matching rule wins.** |
| C6 | No match | The message stays where it is and stays selected. With a single message from the keyboard, the "new rule" dialog opens, prefilled (F3/F5). |
| C7 | Create from message | Picks a list header (List-Id, …) or From, trims it to `<…>`, and guesses the folder from the value (F5). |
| C8 | Management | Its own options UI: add, edit, clone, reorder, delete, and an "invalid folder" flag. |

## 2. Thunderbird filters against those capabilities

| # | Built-in equivalent | Verdict |
|---|---|---|
| C1 | Filter lists belong to each **incoming server**: `folder.getFilterList()`, with POP accounts that are deferred to the global Inbox using the target's list. There are no global filters. Even TB's "Create Filter From Message" says so in a source comment (`mailWindowOverlay.js` `MsgFilters`). | ⚠️ **Gap G3.** Users with several IMAP accounts must copy rules into each account. |
| C2 | Filters can run when Manual ("Run Filters on Selected Messages" / "Run Filters on Folder") or when Archiving (`nsMsgFilterType.Archive`), among other triggers. New filters default to Incoming + Manual (`FilterEditor.js` L188). | ✅, but **an add-on can trigger neither directly** (G1). |
| C3 | Ops: is, isn't, contains, doesn't contain, begins with, ends with (plus others), and multiple terms with "match all" or "match any". Case-insensitive (`nsMsgSearchTerm.cpp` `MatchString`). | ✅ Superset. |
| C4 | From, To, Cc, Subject ✅ **(tested)**. `To or Cc` = attribute `ToOrCC` ✅ **(tested)**. `To/Cc/From/Bcc` = `AllAddresses` ("From, To, Cc, or Bcc") ✅ **(tested)**. `To/From` = two terms with "match any" ✅. `Message-ID` as a custom header ✅ **(tested; the database stores `message-id`)**. **List-Id and other custom headers: see G2.** | ⚠️ **Gap G2.** |
| C4′ | Address fields: `contains` searches the whole header; `is` / `begins with` compare each address's name and email separately (`MatchRfc822String`). Legacy compared the whole header string. | ✅ More forgiving; no action needed. |
| C5 | Once a filter moves a message, no later filter is evaluated for it (`m_stopFiltering`, `nsMsgFilterService.cpp` L683–733). Non-move actions of earlier filters still run. | ✅ **(tested)**: a message matching filters 4 and 5 went to filter 4's folder. |
| C6 | The manual run simply leaves unmatched messages where they are. The *archive* trigger sends them to the normal Archives folder. | Manual ✅. Archive: behavior change. The "open the new-rule dialog on no match" step (F3) needs to know that nothing matched: **G1**. |
| C7 | Built-in "Create Filter From Message" prefills **only an address** (sender, or the clicked address in the header pane), on the message's account. No List-Id, no folder guess. | ⚠️ **Gap G4.** |
| C8 | The Message Filters dialog does everything, and disables filters whose target is invalid. | ✅, but an add-on can't open it (G4), and the user has to find it under Tools. |

## 3. Gaps

**G1: an add-on cannot run filters, or find out which filter would match.**
- The release MV3 API (TB 161) has no filter namespace.
- Calling `goDoCommand("cmd_applyFiltersToSelection")` needs chrome access.
- Upstream request still open: [bug 1590025](https://bugzilla.mozilla.org/show_bug.cgi?id=1590025) "[API Request] Filtering API".
- The **only standard path is `messages.archive(ids)`**, which runs Archiving-trigger filters (§4 option A).
- The built-in "Run Filters on Selected Messages" uses a single filter list for the whole selection: in TB 148 the
  displayed folder's (`gFolder`), in `main` the first selected message's folder's. A mixed-account selection, as
  in a unified Inbox, is therefore filtered with one account's list (source only, not tested).

**G2: custom-header terms such as List-Id don't match in "Run on selected messages" or when Archiving (tested).**
- **Cause:**
  - The selection and archive paths call `applyFilters()` with **no raw headers**.
  - With no raw headers, `MatchArbitraryHeader()` only sees a value stored in the message database
    (`msgHdr.getStringProperty("list-id")`). That value exists only for headers listed in `mailnews.customDBHeaders`.
  - "Run Filters on Folder" uses the search path, which reads the message, so it **does** match.
- Long-standing and still open: [bug 622307](https://bugzilla.mozilla.org/show_bug.cgi?id=622307).
- `main` added an `aRawHeaders` parameter in March 2026 ([bug 2014905], for EWS incoming), but `cmd_applyFiltersToSelection` and
  `MessageArchiver` still pass none.
- **Tested results:**
  - Without the pref: a List-Id filter is ignored by the selection run and by `messages.archive()`; the message
    went to the normal Archives folder.
  - With `mailnews.customDBHeaders = "list-id"`: messages that arrive *afterwards* match on both paths.
  - Existing messages need the index rebuilt (Folder Properties → Repair Folder). Not tested.
- No MailExtension API can set that pref.

[bug 2014905]: https://bugzilla.mozilla.org/show_bug.cgi?id=2014905

**G3: no global rules.** See C1. Nothing in the API addresses it, and the add-on cannot read or copy filters.

**G4: no way to create, prefill or open filters.** There is no API to create a filter, open the Filter Editor
prefilled, or open the Message Filters dialog. That leaves F3, F5 and F4 (rule management) without an add-on entry
point.

## 4. Options

### A. Standard APIs only: "Archive This" = `messages.archive()` + Archiving-trigger filters
- **How it works:**
  - The add-on's run-filters action calls `messages.archive(selectedIds)` (`messagesMove`).
  - TB groups the messages by source folder and runs **that folder's account's** filters that have the Archiving
    trigger set. Messages no filter moves go to the account's Archives folder.
  - **(tested)** with the real API from a temporary add-on: filter-matched messages went to the filters' folders,
    the rest to `Archives/<year>`.
  - Code: `ext-messages.js` `archive()` → `MessageArchiver.sys.mjs` `filterBatch()` / `continueBatch()`.
- **Pros:**
  - No Experiment, no "full access" prompt.
  - Per-account lists are handled correctly, even for mixed selections.
  - First move wins.
  - TB's own UI manages the rules.
- **Cons and constraints, which users must be told:**
  1. **Unmatched messages are archived, not left in place.** This changes C6. F3 (prompt to create a rule) is
     impossible because the add-on can't tell beforehand. Afterwards it could notice, through `messages.onMoved`
     destinations under the `archives` folder, but it could only suggest a rule, never create one.
  2. Each rule must have **"Archiving"** ticked in the filter editor; new filters default to Incoming + Manual. If
     the rule also has **Incoming**, it runs on arrival as well, which is the user's choice.
  3. Archiving must be enabled for the identity, or for accounts with no identity the pref
     `mail.identity.default.archive_enabled`. Otherwise TB skips those messages entirely and no filters run
     (`MessageArchiver.archiveMessages`).
  4. **List-Id rules need `list-id` (etc.) in `mailnews.customDBHeaders`, set by the user through Config Editor,
     plus Repair Folder for existing mail (G2).** This is the main Archive This use case, so the options page must
     explain it.
  5. Only one `MessageArchiver` can run at a time: it throws "Can only have one MessageArchiver running at once"
     and `messages.archive` rejects. Queue the calls and retry.
  6. No rule creation from a message (G4) and no global rules (G3).

### B. Experiment `messageFilters` (narrow): restores C1–C8 except global rules
Proposal: [experiment-message-filters.md](../docs/experiment-message-filters.md).
- `apply(messageIds, {trigger, dryRun})` runs each message's own account's filters for the given trigger, and
  **supplies raw headers**, so List-Id works without the pref. It returns, per message, the matching filter and its
  actions, and leaves unmatched messages alone.
  - `dryRun` makes F3 possible: if nothing would match, open the create-rule flow.
  - **(tested)** Feasible on TB 148 in plain JS: `nsIMsgFilter.MatchHdr(hdr, folder, db, rawHeaders)` with no
    scope set returned `false` for List-Id without headers and `true` with them.
- `openEditor(accountId, prefill)` opens TB's own Filter Editor, prefilled with the add-on's suggestion (F5: list
  header and guessed folder). The user saves it, so the add-on never writes filters silently.
- `openFilterList(accountId)` opens the Message Filters dialog (F4).
- Costs the "full, unrestricted access" install prompt, like the shortcut Experiments.

### C. Keep the add-on's own engine (status quo design in feature-inventory.md)
Standard APIs only, and every legacy behavior is kept, but the user maintains two rule systems. Listed only as the
fallback if A's constraints are unacceptable and B isn't adopted.

### Global rules (G3), under any option
Not solvable with standard APIs. Mitigations:
- Document it, and recommend POP users defer accounts to the global Inbox.
- An Experiment *could* also take a filter list from another account, for example "apply Local Folders' filters
  to this message", because `apply` evaluates with `MatchHdr` and performs the moves itself. That broadens the API
  and departs from Thunderbird's per-account model, so it is left as an open question in the proposal rather than
  part of it.

## 5. Recommendation
- **v2.0 uses option A.** Rename and reframe the action as "Archive with filters". Ship a one-time setup checklist
  on the options page covering:
  - the Archiving trigger on each rule;
  - archiving enabled per identity;
  - `mailnews.customDBHeaders` for list headers, plus Repair Folder;
  - per-account filter lists.
  
  Drop F3 and F5; F4 becomes "use Tools → Message Filters".
- Propose `messageFilters` upstream (comment on bug 1590025) together with the two shortcut proposals. If
  Experiments are adopted anyway (see the shortcut decision in [status.md](status.md)), bundle `messageFilters`
  with them, since the access prompt is paid only once. That restores the leave-in-place behavior, F3, F5 and
  List-Id without user configuration.
- The open decision for the user is in [status.md](status.md).
