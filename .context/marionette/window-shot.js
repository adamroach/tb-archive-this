// Chrome-context: PNG (data URL) of the first window whose document URL, or whose <browser>'s content URL,
// contains arguments[0]. Works for popups and dialogs that `mn.py screenshot` (current window only) misses.
const needle = arguments[0];
for (const win of Services.wm.getEnumerator(null)) {
  const browser = win.document.querySelector("browser");
  if (!win.location.href.includes(needle) && !browser?.currentURI?.spec.includes(needle)) continue;
  const bc = win.browsingContext;
  const scale = win.devicePixelRatio;
  const bitmap = await bc.currentWindowGlobal.drawSnapshot(null, scale, "rgb(255,255,255)", true);
  const canvas = win.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  return canvas.toDataURL("image/png");
}
throw new Error("no window matching " + needle);
