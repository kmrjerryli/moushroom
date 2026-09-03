# Moushroom Privacy

[简体中文](PRIVACY.zh-CN.md)

Moushroom is designed as a personal, static web app.

## Local-only Mode

- Moushroom has no custom account system, backend server, analytics, advertising, or telemetry.
- Imported books, cached files, reading positions, Annotations, Notes, preferences, and presets are stored in the browser using IndexedDB.
- The application shell is cached with the browser's Cache Storage.
- Clearing site data or uninstalling an app while also deleting its browsing data can remove local-only books. Keep original files elsewhere.

## Optional Google Drive Mode

- Drive is disabled unless a deployment supplies `VITE_GOOGLE_CLIENT_ID` and the reader chooses **Connect Drive**.
- Moushroom requests only `drive.file` and `drive.appdata`.
- Books are uploaded only through an explicit reader action and go to `Moushroom Books`.
- Settings, presets, and Drive-book positions use the hidden app-data file `moushroom-state.json`.
- Drive-book Annotations and Notes use the separate hidden app-data file `moushroom-annotations.json`; they are not written into book files.
- OAuth access tokens are kept in memory, not localStorage. Reauthorization may be required after reloads, expiry, updates, or Google's Testing limit.
- A synchronization or authentication failure does not delete local data.

## Hosting providers

GitHub Pages, Netlify, Google, and the reader's browser or network provider may process ordinary connection metadata under their own policies. Moushroom's source does not add tracking requests.

## Removing data

- Delete an Annotation from its expanded card; its attached Note is deleted with it.
- Remove a local-only book from its Library card.
- Use **Remove download** to remove only a device cache for a Drive book.
- Use **Delete** to move an uploaded book to Google Drive Trash after confirmation.
- Browser settings can remove all local site data for a deployment.
- Google Account settings can revoke Moushroom's OAuth access; Google Drive can delete `Moushroom Books` and its contents.

Each personal deployment is operated by its owner. Review your hosting and Google account settings before using real books.
