# Submission review

When asked for a submission review, start the two agents below in parallel, in the background. Both only report: they
must not change files, or run git commands that do. Tell each one where the add-on's source, build command, tests and
project documentation are, and what the add-on does. The bar for both: volunteer reviewers at addons.thunderbird.net
(ATN) read every line by hand and reject what they can't easily follow.

**Agent 1: guides and policy.** Review the add-on as the ATN team would, against all of these, read in full:
- Every guide linked as `guides/*.html` from https://webextension-api.thunderbird.net/en/mv3/ and `/en/mv2/`. Nine were
  known in December 2026: vendoring, sourceCodeSubmission, innerHTML, eventListeners, runtimeMessaging, messageLists,
  vcard, experiments, and manifestV3 (only under `/mv3/`). Use the version that matches the manifest; list the guides
  read and any that couldn't be found.
- The review policy: https://thunderbird.github.io/atn-review-policy/
- The guide for reviewers: https://addons-reviewer-guide.thunderbird.net/add-on-review-guide.md
- For Experiments: https://developer.thunderbird.net/add-ons/mailextensions/experiments

Check every requirement and recommendation, in particular: need for and size of Experiments, and their cleanup; each
permission; reproducible build and third-party code; remote code and unsafe HTML; privacy policy, consent and
disclosure; name, icons, license, links and supported Thunderbird versions (look up the current release and ESR).
Report findings as Blocker, Likely reviewer request or Recommendation, each with guide URL, file:line, problem and fix;
then what is already met; then a draft of the notes to the reviewer.

**Agent 2: code.** Read every file that ships, as someone who knows WebExtensions but has never seen this project:
- Correctness: bugs, races, unhandled rejections, background suspension, cleanup, security, and whether what the
  README, privacy policy and UI claim is true.
- Modern JavaScript: idioms the minimum Thunderbird version supports, where they make code clearer; also code that is
  too clever, unused or left over.
- Readability: file and function size, naming, duplication, long lines, indirection that hides which APIs are called,
  comments that say why.

Report a short verdict with the three to five changes that would help most; then findings by category and severity,
each with file:line, problem and fix, saying which were reproduced and which are only suspected.

**Afterwards:** combine both reports into one prioritized list, and say which findings were verified. Ask the user
about anything that changes scope, defaults, name or license, and wait for the answer before changing code. Then fix
bugs first, cut scope second and restructure last, with a commit and a test run for each step.
