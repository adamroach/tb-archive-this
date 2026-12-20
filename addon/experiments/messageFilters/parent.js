/* Experiment: messageFilters. Runs the user's own Thunderbird message filters on chosen messages, adds filters, and
 * opens Thunderbird's filter windows. No built-in API gives access to filters.
 *
 * Why apply() runs the filters itself instead of using Thunderbird's "Run Filters on Message": that command doesn't
 * say which messages matched, and on-demand runs ignore conditions on custom headers such as List-Id (bug 622307).
 * nsIMsgFilter.MatchHdr() does match them when it is given the message's headers. The actions do the same as
 * nsMsgFilterAfterTheFact::ApplyFilter() in Thunderbird's nsMsgFilterService.cpp. */

"use strict";

// All Experiments of an add-on share one global, so everything but the API class stays inside this function.
var messageFilters = (() => {
  const { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
  const { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const { MsgHdrProcessor } = ChromeUtils.importESModule("resource:///modules/ExtensionMessages.sys.mjs");
  const { getFolder } = ChromeUtils.importESModule("resource:///modules/ExtensionAccounts.sys.mjs");
  const { ExtensionError } = ExtensionUtils;

  const Action = Ci.nsMsgFilterAction;
  const Attrib = Ci.nsMsgSearchAttrib;

  function mailWindow() {
    const win = Services.wm.getMostRecentWindow("mail:3pane");
    if (!win) {
      throw new Error("No mail window is open");
    }
    return win;
  }

  function serverForAccount(accountId) {
    const server = MailServices.accounts.getAccount(accountId)?.incomingServer;
    if (!server) {
      throw new Error(`Account not found: ${accountId}`);
    }
    return server;
  }

  // --- Matching ------------------------------------------------------------------------------------------------

  /** Actions after which Thunderbird evaluates no further filters for the message. */
  const FINAL_ACTIONS = [Action.MoveToFolder, Action.Delete, Action.StopExecution];

  /** The enabled filters that apply to the folder and have "Manually Run" ticked, in list order. */
  function manualFilters(folder) {
    const list = folder.getFilterList(null);
    const filters = [];
    for (let i = 0; i < list.filterCount; i++) {
      const filter = list.getFilterAt(i);
      const isManual = filter.filterType & Ci.nsMsgFilterType.Manual;
      if (isManual && filter.enabled && !filter.temporary && !filter.unparseable) {
        filters.push(filter);
      }
    }
    return filters;
  }

  /** The message's headers in the form nsIMsgFilter.MatchHdr() expects: "Name: value\0Name: value\0…", undecoded. */
  async function rawHeaderBlock(msgHdr) {
    const processor = new MsgHdrProcessor(msgHdr, {
      strFormat: "binarystring",
      bodyFormat: "none",
      stripContinuations: true,
    });
    const { headers } = await processor.getOriginalTree();
    let block = "";
    for (const [name, values] of headers._rawHeaders) {
      for (const value of [values].flat()) {
        block += `${name}: ${value}\0`;
      }
    }
    return block;
  }

  /** Whether the filter has a condition on a header that Thunderbird's message database doesn't hold. */
  function usesCustomHeaders(filter) {
    return filter.searchTerms.some(
      ({ attrib }) => attrib >= Attrib.OtherHeader && attrib < Attrib.kNumMsgSearchAttributes
    );
  }

  function matches(filter, msgHdr, headerBlock) {
    const { folder } = msgHdr;
    if (!filter.needsMessageBody) {
      return filter.MatchHdr(msgHdr, folder, folder.msgDatabase, headerBlock);
    }
    const session = Cc["@mozilla.org/messenger/searchSession;1"].createInstance(Ci.nsIMsgSearchSession);
    session.addScopeTerm(Ci.nsMsgSearchScope.offlineMail, folder);
    for (const term of filter.searchTerms) {
      session.appendTerm(term);
    }
    return session.MatchHdr(msgHdr, folder.msgDatabase);
  }

  // --- Actions -------------------------------------------------------------------------------------------------

  /** Mark for markMsgsOnPop3Server(); a #define in nsIMsgLocalMailFolder.idl, so scripts can't see it. */
  const POP3_FORCE_DEL = 3;

  function copyMessages(source, msgHdrs, destination, isMove, msgWindow) {
    return new Promise((resolve, reject) => {
      const listener = {
        onStartCopy() {},
        onProgress() {},
        setMessageKey() {},
        getMessageId: () => null,
        onStopCopy(status) {
          if (Components.isSuccessCode(status)) {
            resolve();
          } else {
            reject(new Error(`Copy failed: 0x${status.toString(16)}`));
          }
        },
      };
      MailServices.copy.copyMessages(source, msgHdrs, destination, isMove, listener, msgWindow, true /* undo */);
    });
  }

  async function moveOrCopy(action, folder, msgHdrs, msgWindow) {
    const target = MailServices.folderLookup.getFolderForURL(action.targetFolderUri);
    if (!target?.parent || !target.canFileMessages) {
      throw new Error("missingFolder");
    }
    if (target != folder) {
      await copyMessages(folder, msgHdrs, target, action.type == Action.MoveToFolder, msgWindow);
    }
  }

  function markThread(action, folder, msgHdrs) {
    const db = folder.msgDatabase;
    for (const hdr of msgHdrs) {
      // The key only selects the message to notify about. thread.threadKey isn't always the key of a message.
      const thread = db.getThreadContainingMsgHdr(hdr);
      if (action.type == Action.KillThread) {
        db.markThreadIgnored(thread, hdr.messageKey, true, null);
      } else {
        db.markThreadWatched(thread, hdr.messageKey, true, null);
      }
    }
  }

  function reply(action, folder, msgHdrs, msgWindow) {
    const { compose } = MailServices;
    const template = action.strValue;
    for (const hdr of msgHdrs) {
      if (compose.replyWithTemplate.length == 4) {
        compose.replyWithTemplate(hdr, template, msgWindow, folder.server); // up to Thunderbird 153 ESR
      } else {
        compose.replyWithTemplate(hdr, template, folder.server);
      }
    }
  }

  function forward(action, folder, msgHdrs, msgWindow) {
    const { kForwardAsDefault } = Ci.nsIMsgComposeService;
    for (const hdr of msgHdrs) {
      MailServices.compose.forwardMessage(action.strValue, hdr, msgWindow, folder.server, kForwardAsDefault);
    }
  }

  const isPartial = hdr => hdr.flags & Ci.nsMsgMessageFlags.Partial;

  function deleteFromPopServer(folder, msgHdrs, msgWindow) {
    folder.QueryInterface(Ci.nsIMsgLocalMailFolder).markMsgsOnPop3Server(msgHdrs, POP3_FORCE_DEL);
    // Without the copy on the server, messages of which only the headers were downloaded are useless.
    const partial = msgHdrs.filter(isPartial);
    if (partial.length) {
      folder.deleteMessages(partial, msgWindow, true, false, null, false);
    }
  }

  async function runAction(action, folder, msgHdrs, msgWindow) {
    switch (action.type) {
      case Action.MoveToFolder:
      case Action.CopyToFolder:
        await moveOrCopy(action, folder, msgHdrs, msgWindow);
        break;
      case Action.Delete:
        folder.deleteMessages(msgHdrs, msgWindow, false, false, null, true);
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
      case Action.KillThread:
      case Action.WatchThread:
        markThread(action, folder, msgHdrs);
        break;
      case Action.KillSubthread:
        for (const hdr of msgHdrs) {
          folder.msgDatabase.markKilled(hdr.messageKey, true, null);
        }
        break;
      case Action.Reply:
        reply(action, folder, msgHdrs, msgWindow);
        break;
      case Action.Forward:
        forward(action, folder, msgHdrs, msgWindow);
        break;
      case Action.DeleteFromPop3Server:
        deleteFromPopServer(folder, msgHdrs, msgWindow);
        break;
      case Action.FetchBodyFromPop3Server:
        // The download replaces the message, so the remaining actions would have to wait for the new one.
        if (msgHdrs.some(isPartial)) {
          throw new Error("fetchBody");
        }
        break;
      case Action.Custom: // provided by another add-on
        action.customAction.applyAction(msgHdrs, action.strValue, null, Ci.nsMsgFilterType.Manual);
        break;
      case Action.LeaveOnPop3Server: // Thunderbird does nothing for it either
      case Action.StopExecution: // see FINAL_ACTIONS
        break;
      default:
        throw new Error(`Unknown filter action ${action.type}`);
    }
  }

  /**
   * Runs the folder's manual filters on messages in it, setting matched, error and failedFilter on each.
   *
   * @param {nsIMsgFolder} folder
   * @param {{hdr: nsIMsgDBHdr, matched: boolean}[]} messages
   */
  async function applyFilters(folder, messages, msgWindow) {
    const filters = manualFilters(folder);
    // First decide which filters match which messages, then act, filter by filter, as Thunderbird does.
    const matchedBy = new Map(filters.map(filter => [filter, []]));
    const needsHeaders = filters.some(usesCustomHeaders); // reading them can mean downloading the message
    for (const message of messages) {
      try {
        const headerBlock = needsHeaders ? await rawHeaderBlock(message.hdr) : "";
        for (const filter of filters) {
          if (matches(filter, message.hdr, headerBlock)) {
            message.matched = true;
            matchedBy.get(filter).push(message);
            if (filter.sortedActionList.some(action => FINAL_ACTIONS.includes(action.type))) {
              break;
            }
          }
        }
      } catch (e) {
        console.error(e);
        message.error = e.message;
      }
    }
    for (const [filter, matched] of matchedBy) {
      if (!matched.length) {
        continue;
      }
      try {
        for (const action of filter.sortedActionList) {
          await runAction(action, folder, matched.map(message => message.hdr), msgWindow);
        }
      } catch (e) {
        console.error(e);
        for (const message of matched) {
          message.error = e.message;
          message.failedFilter = filter.filterName;
        }
      }
    }
  }

  // --- New filters ---------------------------------------------------------------------------------------------

  const FIELDS = {
    from: Attrib.Sender,
    to: Attrib.To,
    cc: Attrib.CC,
    toOrCc: Attrib.ToOrCC,
    allAddresses: Attrib.AllAddresses,
    subject: Attrib.Subject,
  };

  const OPERATORS = {
    contains: Ci.nsMsgSearchOp.Contains,
    is: Ci.nsMsgSearchOp.Is,
    beginsWith: Ci.nsMsgSearchOp.BeginsWith,
  };

  /** Headers the user can pick in the filter editor. Filters refer to them by their position in this list. */
  const CUSTOM_HEADERS_PREF = "mailnews.customHeaders";

  /** Search attribute for a header not in FIELDS. Adds it to the filter editor's list if it is missing there. */
  function customHeaderAttrib(header) {
    const pref = Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "");
    const headers = pref.split(":").map(h => h.trim()).filter(Boolean);
    let index = headers.findIndex(h => h.toLowerCase() == header.toLowerCase());
    if (index < 0) {
      index = headers.push(header) - 1;
      Services.prefs.setCharPref(CUSTOM_HEADERS_PREF, headers.join(": "));
    }
    return Attrib.OtherHeader + 1 + index;
  }

  /** Creates, but doesn't insert, a filter from a FilterDefinition (see schema.json). */
  function createFilter(list, { name, matchAll, conditions, folderId }) {
    const filter = list.createFilter(name);
    filter.enabled = true;
    filter.filterType = Ci.nsMsgFilterType.Manual;
    for (const { field, operator, value } of conditions) {
      const term = filter.createTerm();
      if (field in FIELDS) {
        term.attrib = FIELDS[field];
      } else {
        term.attrib = customHeaderAttrib(field);
        term.arbitraryHeader = field;
      }
      term.op = OPERATORS[operator];
      const termValue = term.value; // a copy: it must be assigned back
      termValue.attrib = term.attrib;
      termValue.str = value;
      term.value = termValue;
      term.booleanAnd = matchAll;
      filter.appendTerm(term);
    }
    if (folderId) {
      const action = filter.createAction();
      action.type = Action.MoveToFolder;
      action.targetFolderUri = getFolder(folderId).folder.URI;
      filter.appendAction(action);
    }
    return filter;
  }

  /** Equal for filters with the same conditions and target folders. */
  function signature(filter) {
    const terms = filter.searchTerms.map(term => term.termAsString.toLowerCase());
    const moves = filter.sortedActionList.filter(action => action.type == Action.MoveToFolder);
    return JSON.stringify([terms, moves.map(action => action.targetFolderUri)]);
  }

  /** Adds a filter to the account of its target folder. Returns false if an equal filter exists. */
  function addFilter(definition) {
    const list = getFolder(definition.folderId).folder.server.getFilterList(null);
    const filter = createFilter(list, definition);
    for (let i = 0; i < list.filterCount; i++) {
      if (signature(list.getFilterAt(i)) == signature(filter)) {
        return false;
      }
    }
    list.insertFilterAt(list.filterCount, filter);
    list.saveToDefaultFile();
    return true;
  }

  /** Opens Thunderbird's Filter Editor with a new filter, and adds the filter if the user clicks OK. */
  async function editNewFilter(accountId, definition, editors) {
    const parent = mailWindow();
    const list = serverForAccount(accountId).getEditableFilterList(null);
    const headersBefore = Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "");
    const filter = createFilter(list, definition);
    const headersAdded = Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "");

    // The editor can only prefill an existing filter. It doesn't notice that this one isn't in the list yet.
    const args = { filter, filterList: list };
    const features = "chrome,titlebar,resizable,centerscreen,dialog=yes";
    const editor = parent.openDialog("chrome://messenger/content/FilterEditor.xhtml", "", features, args);
    editors.add(editor);
    // The new window first holds about:blank, whose unload must not count as "closed".
    await new Promise(resolve => editor.addEventListener("load", resolve, { once: true }));
    await new Promise(resolve => editor.addEventListener("unload", resolve, { once: true }));
    editors.delete(editor);

    if (args.refresh) { // set by the editor on OK
      list.insertFilterAt(list.filterCount, filter);
      list.saveToDefaultFile();
    } else if (Services.prefs.getCharPref(CUSTOM_HEADERS_PREF, "") == headersAdded) {
      // Cancelled, and the user hasn't changed the header list in the editor: take back what createFilter() added.
      Services.prefs.setCharPref(CUSTOM_HEADERS_PREF, headersBefore);
    }
  }

  // --- API -----------------------------------------------------------------------------------------------------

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

    getAPI({ extension }) {
      const { editors } = this;

      /** The add-on sees only the message of an ExtensionError; other errors become "An unexpected error occurred". */
      const exposeErrors = fn => async (...args) => {
        try {
          return await fn(...args);
        } catch (e) {
          console.error(e);
          throw new ExtensionError(e.message);
        }
      };

      return {
        messageFilters: {
          apply: exposeErrors(async messageIds => {
            const { msgWindow } = mailWindow();
            const messages = messageIds.map(id => ({ hdr: extension.messageManager.get(id), matched: false }));
            for (const [folder, group] of Map.groupBy(messages, message => message.hdr.folder)) {
              await applyFilters(folder, group, msgWindow);
            }
            return messages.map(({ matched, error, failedFilter }) => ({ matched, error, failedFilter }));
          }),

          addFilters: exposeErrors(async definitions =>
            definitions.map(definition => {
              try {
                return { status: addFilter(definition) ? "created" : "duplicate" };
              } catch (e) {
                console.error(e);
                return { status: "error", error: e.message };
              }
            })
          ),

          openEditor: exposeErrors((accountId, definition) => editNewFilter(accountId, definition, editors)),

          openFilterList: exposeErrors(async accountId => {
            mailWindow().MsgFilters(undefined, serverForAccount(accountId).rootFolder);
          }),
        },
      };
    }
  };
})();
