- Research: done (feature-inventory.md, builtin-filters.md, experiment-*.md).
- Implementation (plan: ~/.claude/plans/fuzzy-imagining-russell-of-ee6851ba-17f2-4867-941b-26ca2b93543a.md):
  - Built and verified end to end on TB 148, macOS and Linux (X11 + Wayland): all modules of the plan, `RELEASE-NOTES.md`,
    `dist/archive_this-2.0.0-tb.xpi` (`node tools/build.mjs`).
  - Tests:
    - `node --test 'test/unit/*.test.mjs'`: pure modules.
    - `test/e2e/test_migration.py`, `test/e2e/test_actions.py`: locally (testing-with-marionette.md) or on Linux
      with `E2E_LINUX=x11|wayland` (testing-on-linux.md). Run both platforms after UI or shortcut changes.
  - Not yet verified:
    - Browse tree keyboard navigation (picker and options chooser);
    - the bug-report compose window;
    - Windows shortcut handling; Linux desktop-environment shortcut conflicts (needs a full desktop VM);
    - an upgrade over a real 1.5.0.0 install (prefs migration itself is covered by test_migration.py);
    - out-of-process (`extensions.webextensions.remote=true`) runs.
- ATN listing assets: `submission/` (summary, about, captions, screenshots/{macos,linux}). Regenerate the screenshots with
  `E2E_DIR=<scratch> [E2E_LINUX=x11] python3 tools/screenshots.py [port]` (throwaway profile, light mode, 1280×800).
- Layout:
  - `addon/background/` (main.js wires events → `App`);
  - `addon/shared/` (pure: shortcut, history, folder-match);
  - `addon/ui/{picker,options,shared}`;
  - `addon/experiments/`.
- Decisions:
  - Option B, with all Experiments.
  - "Run filters" = all enabled Manual filters of the message's account.
  - Migrated rules get the Manual trigger only, in the target folder's account. Requirements: requirements.md.
  - Settings (storage.local): `bindings [{id, shortcut, action: runFilters|moveTo|picker, target?, mode?}]`,
    `debug`, `migration`, `history`.
  - A single unmatched message after "Run filters" opens TB's Filter Editor, prefilled (rule-suggest.js).
  - Fresh-install defaults: for each action, the first candidate that `appShortcuts.lookup` reports free
    (migration.js `DEFAULT_CANDIDATES`). On TB 148 macOS and Linux: Ctrl+Alt+F run filters, +V move, +C copy,
    +G go (Ctrl = ⌘ on macOS).
  - Special-folder names come from TB's localized folder names, so no new strings are needed.
- Experiment test add-ons: `node test/e2e/make-test-addon.mjs <dir> <experiment...>` (+ copy experiments/shared).
- Gotcha: all Experiment parent scripts of an add-on share one global. Each parent.js keeps its helpers in a closure
  (`var api = (() => {...; return class ...})()`); otherwise same-named helpers silently override each other.
