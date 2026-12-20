- Research: done (feature-inventory.md, builtin-filters.md, experiment-*.md).
- Implementation (plan: ~/.claude/plans/fuzzy-imagining-russell-of-ee6851ba-17f2-4867-941b-26ca2b93543a.md):
  - Complete; fixes from the submission review are done. Build: `node tools/build.mjs` → `dist/archive_this-2.0.0-tb.xpi`.
  - Supports 153–162 (`strict_max_version`). To raise it: run all tests on the new version and the ESR, then change the
    manifest, RELEASE-NOTES.md and submission/reviewer-notes.md.
  - Tests:
    - `node --test 'test/unit/*.test.mjs'`: pure modules.
    - `test/e2e/test_{migration,actions,regressions}.py`: locally (testing-with-marionette.md) or on Linux with
      `E2E_LINUX=x11|wayland` (testing-on-linux.md). Run both platforms after UI or shortcut changes.
    - `test/e2e/test_filter_actions.py`: reply, forward, POP and thread actions, with fake servers (mail_servers.py).
      macOS only: the container can't reach them. Timed out once on 162 at "reply and forward"; not reproduced.
  - Not yet verified:
    - Browse tree keyboard navigation (picker and options chooser);
    - IMAP accounts;
    - Windows shortcut handling; Linux desktop-environment shortcut conflicts (needs a full desktop VM);
    - an upgrade over a real 1.5.0.0 install (prefs migration itself is covered by test_migration.py);
    - out-of-process (`extensions.webextensions.remote=true`) runs.
- ATN listing assets: `submission/` (reviewer notes, privacy policy, summary, about, captions, screenshots/{macos,linux}). Regenerate the screenshots with
  `E2E_DIR=<scratch> [E2E_LINUX=x11] python3 tools/screenshots.py [port]` (throwaway profile, light mode, 1280×800).
- Layout:
  - `addon/background/` (main.js wires events → `App`);
  - `addon/shared/` (pure: shortcut, history, folder-match);
  - `addon/ui/{picker,options,shared}`;
  - `addon/experiments/`.
- Decisions:
  - Option B, with three Experiments: `messageFilters`, `extendedCommands` (includes the shortcut lookup),
    `archiveThisLegacy` (read-only).
  - All filter actions except Fetch Body (reported to the user). LeaveOnPop3Server does nothing, as in Thunderbird.
  - Failures of filters and commands are shown as notifications (`notifications` permission).
  - The options don't list other add-ons' shortcuts (no `management` permission).
  - License MPL-2.0. Source: https://github.com/adamroach/tb-archive-this
  - "Run filters" = all enabled Manual filters of the message's account.
  - Migrated rules get the Manual trigger only, in the target folder's account. Requirements: requirements.md.
  - Settings (storage.local): `bindings [{id, shortcut, action: runFilters|moveTo|picker, target?, mode?}]`,
    `debug`, `migration`, `history`.
  - A single unmatched message after "Run filters" opens TB's Filter Editor, prefilled (rule-suggest.js).
  - Fresh-install defaults: for each action, the first candidate that `extendedCommands.lookup` reports free
    (migration.js `DEFAULT_CANDIDATES`). On macOS and Linux: Ctrl+Alt+F run filters, +V move, +C copy,
    +G go (Ctrl = ⌘ on macOS).
  - Special-folder names come from TB's localized folder names, so no new strings are needed.
- Experiment test add-ons: `node test/e2e/make-test-addon.mjs <dir> <experiment...>`.
- Gotcha: all Experiment parent scripts of an add-on share one global. Each parent.js keeps its helpers in a closure
  (`var api = (() => {...; return class ...})()`); otherwise same-named helpers silently override each other.
