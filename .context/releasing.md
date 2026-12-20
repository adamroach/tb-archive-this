# Releasing

1. Set `version` in `addon/manifest.json` (the xpi name comes from it). Update `RELEASE-NOTES.md`.
2. `make check`, then `make build` (dist/ isn't in git).
3. Commit and push `main`.
4. Publish on GitHub, tagging the pushed commit (tags are `v<version>`):

   ```
   gh release create v<version> dist/archive_this-<version>-tb.xpi \
     --target "$(git rev-parse HEAD)" --title "Archive This <version>" \
     --notes-file RELEASE-NOTES.md --latest
   ```

5. Submit the same xpi to ATN separately (see submission-review.md, status.md).

The xpi is unsigned; Thunderbird installs unsigned add-ons by default.
