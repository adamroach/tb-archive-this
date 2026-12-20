/* Experiment: messageFilters. Runs the user's own Thunderbird message filters on chosen messages and opens
 * Thunderbird's filter UI. Spec: .context/experiment-message-filters.md.
 *
 * Matching uses nsIMsgFilter.MatchHdr() with the message's raw header block, which makes custom-header conditions
 * (List-Id, ...) work for on-demand runs (Thunderbird bug 622307). Filters that need the message body are matched
 * with a search session instead. Actions are then executed here, filter by filter in list order, with
 * Thunderbird's "a move/delete/stop ends filtering for that message" rule. Works on TB 147+ and current main. */

"use strict";

// Experiment parent scripts share one global: keep everything but the API class in this closure.
var messageFilters = (() => {

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
var { MsgHdrProcessor } = ChromeUtils.importESModule("resource:///modules/ExtensionMessages.sys.mjs");
var { getFolder } = ChromeUtils.importESModule("resource:///modules/ExtensionAccounts.sys.mjs");
var { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

const FilterType = Ci.nsMsgFilterType;
const Action = Ci.nsMsgFilterAction;
const Attrib = Ci.nsMsgSearchAttrib;
const Op = Ci.nsMsgSearchOp;

const TRIGGER_TYPES = {
  incoming: FilterType.Incoming,
  manual: FilterType.Manual,
  archive: FilterType.Archive,
  afterJunk: FilterType.PostPlugin,
  afterSending: FilterType.PostOutgoing,
  periodic: FilterType.Periodic,
};

const FIELD_ATTRIBS = {
  from: Attrib.Sender,
  to: Attrib.To,
  cc: Attrib.CC,
  toorcc: Attrib.ToOrCC,
  alladdresses: Attrib.AllAddresses,
  subject: Attrib.Subject,
};

const OPERATORS = {
  contains: Op.Contains,
  doesntContain: Op.DoesntContain,
  is: Op.Is,
  isnt: Op.Isnt,
  beginsWith: Op.BeginsWith,
  endsWith: Op.EndsWith,
};

/** Mark for markMsgsOnPop3Server(); a #define in nsIMsgLocalMailFolder.idl, so scripts can't see it. */
const POP3_FORCE_DEL = 3;

/** Actions after which Thunderbird evaluates no further filters for the message. */
const TERMINAL_ACTIONS = new Set([Action.MoveToFolder, Action.Delete, Action.StopExecution]);

function mailWindow() {
  return Services.wm.getMostRecentWindow("mail:3pane");
}

function isCustomHeaderAttrib(attrib) {
  return attrib >= Attrib.OtherHeader && attrib < Attrib.kNumMsgSearchAttributes;
}

/** Headers the user can pick in the filter editor. Filters refer to them by their position in this list. */
const CUSTOM_HEADERS_PREF = "mailnews.customHeaders";

/** Header names configured for the filter/search UI ("Customize…"), in attribute order. */
function customHeaders() {
  return Services.prefs
    .getCharPref(CUSTOM_HEADERS_PREF, "")
    .split(":")
    .map(h => h.trim())
    .filter(Boolean);
}

/** Search attribute for a custom header, registering it with the filter UI if it isn't known yet. */
function customHeaderAttrib(header) {
  const headers = customHeaders();
  let index = headers.findIndex(h => h.toLowerCase() == header.toLowerCase());
  if (index < 0) {
    headers.push(header);
    Services.prefs.setCharPref(CUSTOM_HEADERS_PREF, headers.join(": "));
    index = headers.length - 1;
  }
  return Attrib.OtherHeader + 1 + index;
}

function serverForAccount(accountId) {
  const account = MailServices.accounts.getAccount(accountId);
  if (!account?.incomingServer) {
    throw new ExtensionError(`Account not found: ${accountId}`);
  }
  return account.incomingServer;
}

/** "Name: value\0Name: value\0…" as nsIMsgFilter.MatchHdr() expects (raw, undecoded values). */
async function rawHeaderBlock(msgHdr) {
  const processor = new MsgHdrProcessor(msgHdr, {
    strFormat: "binarystring",
    bodyFormat: "none",
    stripContinuations: true,
  });
  const tree = await processor.getOriginalTree();
  let block = "";
  for (const [name, value] of tree.headers._rawHeaders) {
    for (const v of Array.isArray(value) ? value : [value]) {
      block += `${name}: ${v}\0`;
    }
  }
  return block;
}

function copyMessages(srcFolder, msgHdrs, destFolder, isMove, msgWindow) {
  return new Promise((resolve, reject) => {
    MailServices.copy.copyMessages(
      srcFolder,
      msgHdrs,
      destFolder,
      isMove,
      {
        onStartCopy() {},
        onProgress() {},
        setMessageKey() {},
        getMessageId() {
          return null;
        },
        onStopCopy(status) {
          if (Components.isSuccessCode(status)) {
            resolve();
          } else {
            reject(new Error(`copy failed: 0x${status.toString(16)}`));
          }
        },
      },
      msgWindow,
      true /* allowUndo */
    );
  });
}

function replyWithTemplate(msgHdr, templateUri, server, msgWindow) {
  const { compose } = MailServices;
  if (compose.replyWithTemplate.length == 4) {
    compose.replyWithTemplate(msgHdr, templateUri, msgWindow, server); // Thunderbird 153 ESR
  } else {
    compose.replyWithTemplate(msgHdr, templateUri, server);
  }
}

/** Wraps API functions so internal errors reach the caller with their message instead of "unexpected error". */
function exposeErrors(api) {
  return Object.fromEntries(
    Object.entries(api).map(([name, fn]) => [
      name,
      async (...args) => {
        try {
          return await fn(...args);
        } catch (e) {
          if (e instanceof ExtensionError) {
            throw e;
          }
          console.error(`messageFilters.${name}`, e);
          throw new ExtensionError(`messageFilters.${name}: ${e.message ?? e}`);
        }
      },
    ])
  );
}

return class extends ExtensionCommon.ExtensionAPI {
  /** Filter editor windows opened by openEditor(). */
  editors = new Set();

  onShutdown(isAppShutdown) {
    if (!isAppShutdown) {
      for (const editor of this.editors) {
        editor.close();
      }
    }
  }

  getAPI(context) {
    const { extension } = context;
    const { editors } = this;

    const folderId = folder => extension.folderManager.convert(folder).id;

    const describeAction = action => {
      switch (action.type) {
        case Action.MoveToFolder:
        case Action.CopyToFolder: {
          const result = { type: action.type == Action.MoveToFolder ? "move" : "copy" };
          const target = MailServices.folderLookup.getFolderForURL(action.targetFolderUri);
          if (target) {
            result.folderId = folderId(target);
          }
          return result;
        }
        case Action.AddTag:
          return { type: "tag", tag: action.strValue };
        case Action.MarkRead:
          return { type: "markRead" };
        case Action.MarkFlagged:
          return { type: "markFlagged" };
        case Action.Delete:
          return { type: "delete" };
        case Action.StopExecution:
          return { type: "stop" };
        default:
          return { type: "other" };
      }
    };

    /** Evaluates one filter against one message. Body-dependent filters go through a search session. */
    const matches = (filter, msgHdr, folder, headers) => {
      if (filter.needsMessageBody) {
        const session = Cc["@mozilla.org/messenger/searchSession;1"].createInstance(Ci.nsIMsgSearchSession);
        session.addScopeTerm(Ci.nsMsgSearchScope.offlineMail, folder);
        for (const term of filter.searchTerms) {
          session.appendTerm(term);
        }
        return session.MatchHdr(msgHdr, folder.msgDatabase);
      }
      return filter.MatchHdr(msgHdr, folder, folder.msgDatabase, headers);
    };

    /** Executes one filter's actions (in Thunderbird's execution order) on the messages it matched. */
    const runActions = async (filter, folder, msgHdrs, msgWindow) => {
      let movedTo = null;
      let deleted = false;
      for (const action of filter.sortedActionList) {
        switch (action.type) {
          case Action.MoveToFolder:
          case Action.CopyToFolder: {
            const dest = MailServices.folderLookup.getFolderForURL(action.targetFolderUri);
            if (!dest?.parent || !dest.canFileMessages) {
              throw new Error("missingFolder");
            }
            if (dest == folder) {
              break;
            }
            const isMove = action.type == Action.MoveToFolder;
            await copyMessages(folder, msgHdrs, dest, isMove, msgWindow);
            if (isMove) {
              movedTo = dest;
            }
            break;
          }
          case Action.Delete:
            folder.deleteMessages(msgHdrs, msgWindow, false, false, null, true);
            deleted = true;
            break;
          case Action.MarkRead:
            folder.markMessagesRead(msgHdrs, true);
            break;
          case Action.MarkUnread:
            folder.markMessagesRead(msgHdrs, false);
            break;
          case Action.MarkFlagged:
            folder.markMessagesFlagged(msgHdrs, true);
            break;
          case Action.AddTag:
            folder.addKeywordsToMessages(msgHdrs, action.strValue);
            break;
          case Action.ChangePriority:
            for (const hdr of msgHdrs) {
              hdr.priority = action.priority;
            }
            break;
          case Action.JunkScore:
            folder.setJunkScoreForMessages(msgHdrs, String(action.junkScore), "filter", -1);
            break;
          case Action.Custom:
            action.customAction?.applyAction(msgHdrs, action.strValue, null, FilterType.Manual, msgWindow);
            break;
          case Action.KillThread:
          case Action.WatchThread:
            for (const hdr of msgHdrs) {
              const db = folder.msgDatabase;
              const thread = db.getThreadContainingMsgHdr(hdr);
              // The key only selects the message to notify about. thread.threadKey isn't always a message's key.
              if (action.type == Action.KillThread) {
                db.markThreadIgnored(thread, hdr.messageKey, true, null);
              } else {
                db.markThreadWatched(thread, hdr.messageKey, true, null);
              }
            }
            break;
          case Action.KillSubthread:
            for (const hdr of msgHdrs) {
              folder.msgDatabase.markKilled(hdr.messageKey, true, null);
            }
            break;
          case Action.Reply:
            for (const hdr of msgHdrs) {
              replyWithTemplate(hdr, action.strValue, folder.server, msgWindow);
            }
            break;
          case Action.Forward:
            for (const hdr of msgHdrs) {
              const { kForwardAsDefault } = Ci.nsIMsgComposeService;
              MailServices.compose.forwardMessage(action.strValue, hdr, msgWindow, folder.server, kForwardAsDefault);
            }
            break;
          case Action.DeleteFromPop3Server: {
            folder.QueryInterface(Ci.nsIMsgLocalMailFolder).markMsgsOnPop3Server(msgHdrs, POP3_FORCE_DEL);
            // Without the copy on the server, messages of which only the headers were downloaded are useless.
            const partial = msgHdrs.filter(hdr => hdr.flags & Ci.nsMsgMessageFlags.Partial);
            if (partial.length) {
              folder.deleteMessages(partial, msgWindow, true, false, null, false);
            }
            break;
          }
          case Action.FetchBodyFromPop3Server:
            // The download replaces the message, so the remaining actions would have to wait for the new one.
            if (msgHdrs.some(hdr => hdr.flags & Ci.nsMsgMessageFlags.Partial)) {
              throw new Error("fetchBody");
            }
            break;
          case Action.LeaveOnPop3Server:
          case Action.StopExecution:
            break;
          default:
            throw new Error(`Unknown filter action ${action.type}`);
        }
      }
      return { movedTo, deleted };
    };

    return {
      messageFilters: exposeErrors({
        async apply(messageIds, options) {
          options ??= {};
          const filterType = TRIGGER_TYPES[options.trigger ?? "manual"];
          const msgWindow = mailWindow()?.msgWindow ?? null;
          const results = new Map(); // messageId → FilterResult
          const byFolder = new Map(); // nsIMsgFolder → [{id, hdr}]

          for (const id of messageIds) {
            const hdr = extension.messageManager.get(id);
            if (!hdr?.folder) {
              results.set(id, { messageId: id, matched: [], error: "Message not found" });
              continue;
            }
            results.set(id, { messageId: id, matched: [], folderId: folderId(hdr.folder) });
            if (!byFolder.has(hdr.folder)) {
              byFolder.set(hdr.folder, []);
            }
            byFolder.get(hdr.folder).push({ id, hdr });
          }

          for (const [folder, entries] of byFolder) {
            const list = folder.getFilterList(null);
            const filters = [];
            for (let i = 0; i < list.filterCount; i++) {
              const f = list.getFilterAt(i);
              if (f.enabled && !f.temporary && !f.unparseable && f.filterType & filterType) {
                filters.push(f);
              }
            }
            if (!filters.length) {
              continue;
            }
            const needsHeaders = filters.some(f => f.searchTerms.some(t => isCustomHeaderAttrib(t.attrib)));

            // 1. Decide, per message, which filters match (stopping after a terminal action).
            const hits = new Map(filters.map(f => [f, []])); // filter → [{id, hdr}]
            for (const entry of entries) {
              let headers = "";
              if (needsHeaders) {
                try {
                  headers = await rawHeaderBlock(entry.hdr);
                } catch (e) {
                  console.error(e);
                }
              }
              for (const filter of filters) {
                let matched = false;
                try {
                  matched = matches(filter, entry.hdr, folder, headers);
                } catch (e) {
                  console.error(`messageFilters: matching "${filter.filterName}" failed`, e);
                }
                if (!matched) {
                  continue;
                }
                const actions = filter.sortedActionList;
                results.get(entry.id).matched.push({ name: filter.filterName, actions: actions.map(describeAction) });
                hits.get(filter).push(entry);
                if (actions.some(a => TERMINAL_ACTIONS.has(a.type))) {
                  break;
                }
              }
            }
            if (options.dryRun) {
              continue;
            }

            // 2. Execute, filter by filter, in list order (as Thunderbird does).
            for (const [filter, filterHits] of hits) {
              if (!filterHits.length) {
                continue;
              }
              try {
                const { movedTo, deleted } = await runActions(filter, folder, filterHits.map(e => e.hdr), msgWindow);
                for (const { id } of filterHits) {
                  const result = results.get(id);
                  if (deleted) {
                    delete result.folderId;
                  } else if (movedTo) {
                    result.folderId = folderId(movedTo);
                  }
                }
              } catch (e) {
                console.error(e);
                for (const { id } of filterHits) {
                  results.get(id).error = String(e.message ?? e);
                  results.get(id).failedFilter = filter.filterName;
                }
              }
            }
          }
          return messageIds.map(id => results.get(id));
        },

        async openEditor(accountId, prefill) {
          prefill ??= {};
          const parent = mailWindow();
          if (!parent) {
            throw new ExtensionError("No mail window is open");
          }
          const server = serverForAccount(accountId);
          const list = server.getEditableFilterList(null);
          const headersBefore = Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "");
          const filter = list.createFilter(prefill.name ?? "");
          filter.enabled = true;
          filter.filterType = (prefill.triggers ?? ["incoming", "manual"]).reduce(
            (type, t) => type | TRIGGER_TYPES[t],
            FilterType.None
          );
          for (const condition of prefill.conditions ?? []) {
            const term = filter.createTerm();
            const field = condition.field.toLowerCase().replace(/[\s_-]/g, "");
            if (field in FIELD_ATTRIBS) {
              term.attrib = FIELD_ATTRIBS[field];
            } else {
              term.attrib = customHeaderAttrib(condition.field);
              term.arbitraryHeader = condition.field;
            }
            term.op = OPERATORS[condition.operator];
            const value = term.value;
            value.attrib = term.attrib;
            value.str = condition.value;
            term.value = value;
            term.booleanAnd = prefill.matchAll ?? true;
            filter.appendTerm(term);
          }
          for (const def of prefill.actions ?? []) {
            const action = filter.createAction();
            if (def.type == "move" || def.type == "copy") {
              action.type = def.type == "move" ? Action.MoveToFolder : Action.CopyToFolder;
              if (def.folderId) {
                action.targetFolderUri = getFolder(def.folderId).folder.URI;
              }
            } else if (def.type == "tag") {
              action.type = Action.AddTag;
              action.strValue = def.tag ?? "";
            } else {
              action.type =
                { markRead: Action.MarkRead, markFlagged: Action.MarkFlagged, delete: Action.Delete, stop: Action.StopExecution }[
                  def.type
                ] ?? Action.None;
            }
            filter.appendAction(action);
          }

          const headersAdded = Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "");
          // "Edit" mode shows the prefilled filter without inserting it; we insert it ourselves on OK.
          const args = { filter, filterList: list };
          const dialog = parent.openDialog(
            "chrome://messenger/content/FilterEditor.xhtml",
            "",
            "chrome,titlebar,resizable,centerscreen,dialog=yes",
            args
          );
          // The new window first holds about:blank, whose unload must not count as "closed".
          editors.add(dialog);
          await new Promise(resolve => dialog.addEventListener("load", resolve, { once: true }));
          await new Promise(resolve => dialog.addEventListener("unload", resolve, { once: true }));
          editors.delete(dialog);
          if (!args.refresh) {
            // Cancelled: take back the header added above, unless the user has changed the list in the editor.
            if (Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "") == headersAdded) {
              Services.prefs.setCharPref(CUSTOM_HEADERS_PREF, headersBefore);
            }
            return { saved: false };
          }
          list.insertFilterAt(list.filterCount, filter);
          list.saveToDefaultFile();
          return { saved: true, name: filter.filterName };
        },

        async openFilterList(accountId) {
          const win = mailWindow();
          if (!win) {
            throw new ExtensionError("No mail window is open");
          }
          const folder = accountId ? serverForAccount(accountId).rootFolder : undefined;
          win.MsgFilters(undefined, folder);
        },
      }),
    };
  }
};
})();
