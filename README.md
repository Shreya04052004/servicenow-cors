# Inspect Headers extension

This Chrome extension adds a DevTools panel that shows two headers per tab:

- `x-usertoken` (from request headers)
- `x-is-logged-in` (from response headers)

Both values are parsed as JSON when possible and displayed in the DevTools panel.

Install locally:

1. Open `chrome://extensions` in Chrome.
2. Enable "Developer mode".
3. Click "Load unpacked" and choose this `extension` folder.
4. Open DevTools for a page, find the "Headers" panel, and watch the output while the page makes requests.

Notes:
- The extension listens to all URLs; adjust `host_permissions` in `manifest.json` if needed.
- If headers are not visible, ensure the page triggers network requests in the inspected tab.
