The filter experiment should not apply filters from one account to another.

First and foremost: maintaining the prefs, to the extent possible, is considred a critical
feature. The addon must use a prefs migration mechanism that keeps the user's preferences.
When migrating filter rules, they should be associated with the account that the target
folder resides in. Release notes should call this out as a change in behavior, and tell
users how to work around it (i.e., "if you need to have this filter available in more
than one account, create a matching filter rule in every account you wish to have it available
in")

Because of the prefs preservation, we wish to include both experiments with the add-on, for
two reasons: first, the migration will require the all-permissions prompt anyway, so there
is no drawback to including them; and second, to maintain users' keybindings, we need support
for unmodified keystrokes.

We will be making the following functional changes as compared to the previous versions:

- The choice of a fixed, limited number of hotkeys has always been artificial. The rewrite
  should instead use a flexible set of keybindings (a list with add/remove affordances).
  This should be implemented via a unified "key-binding-to-folder" mapping instead of the
  current "one tab for presets and another tab for binding keys to presets" implementation.

- File folder selection in the previous version was inconsistent between a quicksilver-style
  partial-match input and a full "filetree"-style selector. These should be merged to be
  a single experience: the user is first presented with the quicksilver-style selector, but
  that selector has a button on it that opens the full filetree navigation instead.

- In addition to the dropdowns to set keybindings, the configuration should allow users
  to click a "set keybinding" button (or similar), and then simply press the key combination

Make sure the translations that are currently wired up get copied into the project. These
are high-quality, human-supplied translations that we do not want to lose. The ones that
are not wired up are old, low-quality machine translantions from technology that is nearly
two decades old by now, and should be discarded. Keep new labels to a minimum; where necessary,
include your own translations into the languages that are currently implemented. Of course,
the l10n implementation should take great care to follow the most recent idioms used by
Thunderbird. Include an affordance to show the translators credits.

Favor modern JS class design over the current `var x = {}` approach. Use modern idioms.
Any inefficiences identified during rewriting should be addressed.

Maintain the same icon. Make sure packaging is set up so that this addon replaces the
previous version.
