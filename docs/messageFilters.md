# Experiment `messageFilters`: run the user's message filters, and help create them

- **Code:** [parent.js](../addon/experiments/messageFilters/parent.js),
  [schema.json](../addon/experiments/messageFilters/schema.json)
- **Proposed for Thunderbird:** yes. Related request:
  [bug 1590025](https://bugzilla.mozilla.org/show_bug.cgi?id=1590025), "[API Request] Filtering API".
- **Evidence:** behavior tested on Thunderbird 148 (macOS); the source it depends on was checked again in 153.9 ESR and
  162. The Experiment itself is tested on 148, 153.9 ESR, 162 and 163 beta 4. Background:
  [builtin-filters.md](../.context/builtin-filters.md)

## The problem
Message filters are Thunderbird's rule system, but add-ons can't use them. No API can:
- run filters on chosen messages, or tell which messages matched;
- create a filter;
- open the filter editor or the Message Filters window.

So each add-on that files mail brings its own rules, with its own editor and storage, and users end up with two sets of
rules that don't know about each other. Archive This 1.x was one of these add-ons.

The closest thing is `messages.archive()`, which runs the filters for archiving. But it then archives every message that
no filter moved, and doesn't report what happened.

## Who needs this
- Add-ons that file or clean up mail could use the rules people already have.
- "Create a rule from this message", from a mailing list or a sender.
- Add-ons that replace their own rules with filters, as Archive This does, and need to import the old ones.

## The API
| Member | What it does |
|---|---|
| `apply(messageIds)` | Runs the manual filters of each message's own account. Returns `{matched, error?, failedFilter?}` for each message. |
| `addFilters(definitions)` | Adds filters that run manually and move messages to a folder. Each goes into the account of its folder, unless an equal filter exists. Returns `created`, `duplicate` or `error` for each. |
| `openEditor(accountId, definition)` | Opens Thunderbird's filter editor, filled in. The filter is only added if the user clicks OK. |
| `openFilterList(accountId)` | Opens the Message Filters window for an account. |

A definition has a name, conditions (field, operator and value), whether all conditions must match, and a folder.

## How it behaves
- **Which filters run:** those that are enabled and have "Manually Run" ticked, in the order of the list.
- **Order:** it first finds the matches for all messages, then runs the actions filter by filter, as Thunderbird does. A
  message that a filter moves or deletes is not given to later filters. The same goes for "Stop Filter Execution".
- **All actions are supported** except "Fetch Body from POP Server", which is reported as the error `fetchBody`. It
  replaces the message, so the remaining actions would have to wait for the new one. "Leave on POP Server" does nothing,
  as in Thunderbird.
- **Failures** are reported for each message, with the name of the filter. The other filters still run.
- **Headers:** conditions on headers such as List-Id need the header in the preference `mailnews.customHeaders`.
  `addFilters()` and `openEditor()` add it, and `openEditor()` takes it back if the user cancels.
- **Cleanup:** when the add-on stops, filter editors it opened are closed. Filters stay, as they are the user's.

## Why it runs the actions itself
Thunderbird's own function for this, `nsIMsgFilterService.applyFilters()`, only reports how the whole run ended, not
which messages matched. Archive This needs that to keep the other messages selected, and to offer a new filter if nothing
matched. So the Experiment matches each filter with `nsIMsgFilter.MatchHdr()`, and runs its actions as
`nsMsgFilterAfterTheFact::ApplyFilter()` does in `nsMsgFilterService.cpp`.

Some actions also exist as WebExtension APIs, such as moving or tagging. They are run here too, because one filter can
mix them with actions that have no API, and all have to run in order.

## Privacy and abuse
- `apply()` only does what the user's filters say, but that includes deleting messages, and sending mail with "Reply
  with Template" and "Forward Message to".
- `addFilters()` adds filters without asking. They only move messages, and only when run manually. Archive This uses it
  once, to import the rules of 1.x, and shows how many it added.
- A built-in API should have its own permission, such as "Read, create and run your message filters".

## Evidence
| Claim | How it was checked |
|---|---|
| "Run Filters on Message" ignores conditions on headers such as List-Id ([bug 622307](https://bugzilla.mozilla.org/show_bug.cgi?id=622307)) | Tested on 148. 153.9 ESR and 162 still pass no headers to `applyFilters()` (`cmd_applyFiltersToSelection` in `mailCommon.js`). |
| `MatchHdr()` does match them if it is given the headers | Tested on 148. Covered by the end-to-end tests since. |
| `messages.archive()` runs the filters for archiving, then archives the rest | Tested on 148 with a temporary add-on. |
| Each account has its own list of filters | `nsIMsgFolder.getFilterList()`, and the Message Filters window. |

## What a built-in API could do differently
- Say what would happen without doing it: which filters match, and what they would do.
- Return which filters matched and what they did, instead of just whether one matched.
- Run filters of other kinds, such as those for archiving.
- Offer all conditions and actions in definitions, and report whether the user saved the filter.
- List, change and delete filters, as bug 1590025 asks. Filters have no stable id today, which this would need.
- Run the actions in Thunderbird's own code, with `applyFilters()` reporting its results. The Experiment would then no
  longer need a second implementation.

Fixing bug 622307 would help everybody, with or without add-ons.
