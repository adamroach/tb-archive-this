# Experiment `archiveThisLegacy`: read the settings of Archive This 1.x

- **Code:** [parent.js](../addon/experiments/archiveThisLegacy/parent.js),
  [schema.json](../addon/experiments/archiveThisLegacy/schema.json)
- **Proposed for Thunderbird:** no. It only serves this add-on.

## The problem
Archive This 1.x was not a WebExtension. It kept its settings where WebExtensions can't read them: in Thunderbird's
preferences, and in an SQLite file in the profile. Without this Experiment, people who upgrade would lose their rules, key
bindings, and the folders that the picker has learned.

## The API
`read()` takes no arguments, and returns:

| Property | Contents |
|---|---|
| `prefs` | the preferences `archive-this.filters`, `.presets`, `.keys` and `.debug`, or `null` if never set |
| `stringmap` | the learned folders, from `archive_this.sqlite` |
| `folders` | for each folder in these settings, its WebExtension id, account, path and name, or `null` if it no longer exists |

## How it behaves
- It is read-only. The old settings are never changed or deleted.
- It can read nothing else: the names of the preferences and of the file are fixed in the code.
- It is used once, when 2.0 first starts. [migration.js](../addon/background/migration.js) turns the result into filters
  and key bindings.

It can be removed once few people still upgrade from 1.x.
