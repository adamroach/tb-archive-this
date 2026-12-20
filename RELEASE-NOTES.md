# Archive This 2.0.0

Archive This has been rewritten for current Thunderbird (version 148 or later). Your settings from
Archive This 1.x are imported automatically the first time 2.0 starts. A summary of what was imported
appears at the top of the Archive This options page.

## Filters now live in Thunderbird's Message Filters

Archive This no longer keeps its own list of filter rules. Your rules are converted into ordinary
Thunderbird message filters (**Tools › Message Filters**), set to run manually. "Run Filters" runs
those filters on the selected messages. You can edit them with all the conditions and actions
Thunderbird offers, and turn on other triggers such as "Getting New Mail" if you want them.

**Change in behavior: filters now belong to one account.** In 1.x every rule applied to messages in
any account. Thunderbird keeps a separate filter list for each account, so each imported rule goes into
the account that holds its destination folder. It only runs on messages in that account.

If you need to have this filter available in more than one account, create a matching filter rule in
every account you wish to have it available in. The options page has a "Message Filters" button for
each account.

Also note:
- "Run Filters" runs **all** enabled manual filters of the message's account, in their list order, not
  only the ones imported from Archive This.
- Mailing-list conditions such as List-Id now match when filters are run by hand, too. For filters that
  need such a header, Archive This adds it to the list of headers in Thunderbird's filter editor.
- All filter actions work, including replying and forwarding, except "Fetch Body from POP Server". If a
  filter fails, a notification tells you which one and why.
- Rules whose destination folder no longer exists cannot be imported. They are listed on the options
  page.
- "Create Filter from Message" now opens Thunderbird's own filter editor, filled in from the message.

## Key bindings

- The nine fixed presets and the separate key settings are replaced by one list of key bindings.
  Each binding links a key combination to an action: Run Filters, move to a folder, or open the
  Move / Copy / Go To folder picker. Add as many as you like.
- To set a key, click its button and press the combination, or choose the modifiers and key from
  the lists.
- Conflicts with Thunderbird's own shortcuts, or between your own bindings, are shown next to the
  binding.
- Keys without modifiers work as before, unless Thunderbird itself already uses that key. They are off
  while you type in a text field.

## Folder picker

The quick-search picker and the folder tree are now a single window. Type to search, as before, or
click **Browse…** to pick from the full folder tree.

## Permissions

Archive This 2.0 asks for full access to Thunderbird when it is installed. It needs this to import
your 1.x settings, to run Thunderbird's message filters, and to support key bindings without
modifier keys. None of these is possible with the standard add-on permissions.

Archive This collects nothing and makes no network connections of its own. "File Bug Report" opens a
draft for you to review, with your key bindings (including folder names), the number of imported rules,
account types, Thunderbird version, operating system and language.

## Translations

The German, Dutch, French, Japanese, Polish, Russian, Spanish, Swedish and Traditional Chinese
translations are kept. Translator credits are on the options page. Older, incomplete translations
have been removed.
