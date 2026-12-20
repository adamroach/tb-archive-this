# Needs Node.js 22.2 or later; the end-to-end tests also need Python 3 and Thunderbird.
#
# To test with another Thunderbird:   make e2e TB=/path/to/thunderbird
# Without windows:                    make e2e MOZ_HEADLESS=1
# On Linux, in a container:           make e2e-linux E2E_LINUX=wayland
#                                     (setup: .context/testing-on-linux.md)

E2E := migration actions regressions filter_actions
# The container can't reach the mail servers that test_filter_actions.py starts.
E2E_IN_CONTAINER := migration actions regressions

export PYTHONDONTWRITEBYTECODE := 1

.PHONY: help build test e2e e2e-linux check locales clean

help:
	@echo "make build      package addon/ as dist/archive_this-<version>-tb.xpi"
	@echo "make test       unit tests"
	@echo "make e2e        end-to-end tests in a real Thunderbird, with a throwaway profile"
	@echo "make e2e-linux  the same in a Linux container (E2E_LINUX=x11 or wayland)"
	@echo "make check      unit and end-to-end tests"
	@echo "make locales    regenerate addon/_locales from v1/ and tools/l10n-additions.json"
	@echo "make clean      delete dist/"

build:
	node tools/build.mjs

test:
	node --test 'test/unit/*.test.mjs'

# Each test builds the add-on itself.
e2e:
	@set -e; for t in $(E2E); do echo "== $$t"; python3 test/e2e/test_$$t.py; done

e2e-linux:
	@set -e; export E2E_LINUX=$${E2E_LINUX:-x11}; for t in $(E2E_IN_CONTAINER); do echo "== $$t"; python3 test/e2e/test_$$t.py; done

check: test e2e

locales:
	node tools/convert-locales.mjs

clean:
	rm -rf dist
