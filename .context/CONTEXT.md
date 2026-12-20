This file is meant to serve as a high-level introduction to the project, with
details in separate markdown files in the same directory. Add files as needed
and ensure all files are kept up to date

Project: from-scratch Manifest V3 MailExtension rewrite of the legacy XUL add-on
"Archive This" (source: ../v1/, kept unchanged).

Current topics include:
* [status.md](status.md) - The current status of the project
* [feature-inventory.md](feature-inventory.md) - Legacy features and how each maps to MailExtension APIs; lists API gaps
* [builtin-filters.md](builtin-filters.md) - Replacing the add-on's rule engine with TB Message Filters: gaps, tests, options
* [testing-with-marionette.md](testing-with-marionette.md) - How to launch a throwaway Thunderbird and drive/inspect it (and add-ons) via Marionette; tools in marionette/
* [testing-on-linux.md](testing-on-linux.md) - Running the E2E tests and screenshots on Linux (X11/Wayland) in a Colima container
* [submission-review.md](submission-review.md) - How to review the add-on with two agents before submitting it to ATN
* [releasing.md](releasing.md) - How to publish a release (tag + xpi) on GitHub
* [../docs/](../docs/) - One document per shipped Experiment: purpose, API, behavior, evidence, ideas for a built-in API. Update it with the code
