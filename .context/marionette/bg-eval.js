// Chrome-context script: run code inside an add-on's background page, with its `browser`/`messenger` APIs.
// arguments[0] = add-on id, arguments[1] = body of an async function (use `return`), arguments[2] = JSON-able arg (available as `arg`).
// Returns the (JSON-serialized) result. Wakes nothing: the background must be running (MV3 event pages may be suspended;
// if no background view is found, trigger an event or reload the add-on first).
const [id, body, arg] = arguments;
const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
const ext = ExtensionParent.GlobalManager.getExtension(id);
if (!ext) throw new Error("add-on not loaded: " + id);
const view = [...ext.views].find(v => v.viewType == "background");
if (!view) throw new Error("no background view for " + id + " (suspended?)");
const win = view.xulBrowser.contentWindow;
if (!win) throw new Error("background is out-of-process; start TB with extensions.webextensions.remote=false (start-tb.sh does)");
// Sandbox with the page's principal and the page as prototype: sees `browser`, `messenger` and page globals,
// and is not subject to the page CSP (which blocks eval/Function).
const sb = Cu.Sandbox(win, { sandboxPrototype: win, wantXrays: false });
sb.arg = Cu.cloneInto(arg ?? null, sb);
const json = await Cu.evalInSandbox(
  "(async () => { const r = await (async () => {" + body + "\n})(); return JSON.stringify(r ?? null); })()", sb);
return JSON.parse(json);
