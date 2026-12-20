- Research: done (feature-inventory.md, builtin-filters.md, docs/).
- Implementation:
  - Complete, reviewed (submission-review.md) and published on GitHub (release `v2.0.0`, with the xpi). Not yet submitted to ATN.
  - Before submitting: `make build` (dist/ isn't in git), then enter `submission/privacy-policy.txt` and
    `submission/reviewer-notes.md` on ATN.
  - Supports 148 and later (the author uses 148). All tests pass on 148.0.1, 153.9.0esr, 162.0 and 163.0b4 (macOS,
    2026-12-20); 149 to 152 are untested. No `strict_max_version`, by decision of the author.
  - On 148, a `<key>` is only disabled by `disabled="true"`, not by an empty attribute.
  - Tests:
    - Commands: run `make` for a list. `make check` runs everything on the local Thunderbird.
    - `test/unit/`: pure modules.
    - `test/e2e/test_{migration,actions,regressions}.py`: locally (testing-with-marionette.md) or on Linux with
      `E2E_LINUX=x11|wayland` (testing-on-linux.md). Run both platforms after UI or shortcut changes.
    - `test/e2e/test_filter_actions.py`: reply, forward, POP and thread actions, with fake servers (mail_servers.py).
      macOS only: the container can't reach them. Timed out once on 162 at "reply and forward"; not reproduced.
  - Upgrade from a real 1.5.0.0 install: verified 2026-12-20 on a copy of the author's profile (148.0.1 and 162.0, network blocked):
    all rules with an existing folder, keys and learned folders imported; the rest reported; nothing repeated on restart.
  - Not yet verified:
    - The `extensionDescription` translations (by Claude) need a native speaker's check;
    - Browse tree keyboard navigation (picker and options chooser);
    - IMAP accounts while connected;
    - Windows shortcut handling; Linux desktop-environment shortcut conflicts (needs a full desktop VM);
    - out-of-process (`extensions.webextensions.remote=true`) runs.
- ATN listing assets: `submission/` (reviewer notes, privacy policy, summary, about, captions, screenshots/{macos,linux}). Regenerate the screenshots with
  `E2E_DIR=<scratch> [E2E_LINUX=x11] python3 tools/screenshots.py [port]` (throwaway profile, light mode, 1280×800).
- Layout:
  - `v1/` (Archive This 1.x with its history; not shipped);
  - `addon/background/` (main.js wires events → `App`);
  - `addon/shared/` (pure: shortcut, history, folder-match);
  - `addon/ui/{picker,options,shared}`;
  - `addon/experiments/`.
- Decisions:
  - Option B, with three Experiments: `messageFilters`, `extendedCommands` (includes the shortcut lookup),
    `archiveThisLegacy` (read-only).
  - All filter actions except Fetch Body (reported to the user). LeaveOnPop3Server does nothing, as in Thunderbird.
  - Failures of filters and commands are shown as notifications (`notifications` permission).
  - The options name other add-ons only where their shortcut conflicts (no `management` permission).
  - License MPL-2.0. Source: https://github.com/adamroach/tb-archive-this, branch `main`. The tag `v1.5.0.0` is the last
    1.x state, with its old layout.
  - Translations: change `v1/` or `tools/l10n-additions.json`, then `make locales`. Don't edit `addon/_locales`.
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
