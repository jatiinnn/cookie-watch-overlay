
# Cookie Watch Overlay

A Chrome extension that provides a real-time overlay interface for monitoring and managing cookies on any website. The extension demonstrates advanced browser extension development practices with a focus on security, minimal permissions, and event-driven architecture.

## Features

- **Real-time Cookie Monitoring**: View all cookies for the current domain and its subdomains
- **Runtime Permission Management**: Grant and revoke cookie access permissions per domain
- **Cookie Details**: Display comprehensive cookie information including domain, path, security flags, and values
- **Cookie Clearing**: Clear all cookies for the current domain with one click
- **Live Updates**: Real-time updates when cookies change
- **Modern UI**: Clean, responsive overlay interface with proper state management
- **Security-First Design**: Proper HTML escaping, Content Security Policy, and isolated execution

## Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" in the top right
4. Click "Load unpacked" and select the extension directory
5. The extension icon will appear in your toolbar

## Usage

1. **Open the Overlay**: Click the extension icon on any website to open the Cookie Watch overlay
2. **Grant Permissions**: Click "Grant Cookie Access" to allow the extension to read cookies
3. **View Cookies**: Click "Show Cookies" to display all cookies for the current domain
4. **Manage Cookies**: Use "Clear All Cookies" to remove all cookies for the domain
5. **Revoke Access**: Use "Revoke Permission" to remove the extension's access
6. **Retry on Denial**: If permission is denied, use "Try Again" to request access again

## Architecture

The extension follows Chrome Extension Manifest V3 architecture with a focus on security and minimal permissions:

### Files Structure

```
cookie-watch-overlay/
├── manifest.json          # Extension manifest and permissions
├── background.js          # Service worker for background tasks
├── content.js            # Content script for overlay injection
├── overlay.html          # Overlay interface HTML
├── overlay.js            # Overlay functionality and UI logic
├── overlay.css           # Overlay styling
├── icons/                # Extension icons
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md             # This file
```

### Key Components

- **Background Script** (`background.js`): Handles permission management, cookie operations, and real-time updates
- **Content Script** (`content.js`): Injects and manages the overlay iframe
- **Overlay Interface** (`overlay.html/js/css`): User interface for cookie management
- **Manifest** (`manifest.json`): Extension configuration and permissions

## Technical Implementation

### Permission Strategy & Justification

**Minimal Initial Permissions:**
- `activeTab`: Only requested at install time, provides access to the current tab when the extension icon is clicked
- This follows the principle of least privilege by not requesting broad permissions upfront

**Runtime Cookie Permission:**
- `cookies` permission is requested at runtime, not declared in the manifest
- **Why Runtime?** This allows users to make informed decisions about cookie access per domain
- **Security Benefit:** Prevents the extension from automatically gaining access to all cookies across all sites
- **User Control:** Users can grant access only when they need to inspect cookies on a specific site

**Origin Pattern Strategy:**
- Requests access to specific origin patterns: `${origin}/*`, `${baseDomain}/*`, `*.${baseDomain}/*`
- This provides comprehensive coverage for subdomain cookies while maintaining minimal scope
- Example: On `accounts.google.com`, requests access to `*.google.com/*` to capture all Google cookies

### Asynchronous Communication Architecture

**Message Passing Flow:**
1. **Content Script → Background**: Uses `chrome.runtime.sendMessage()` for:
   - `HAS_PERMISSION`: Check current permission status
   - `REQUEST_PERMISSION`: Request cookie access
   - `REVOKE_PERMISSION`: Remove granted permissions
   - `GET_COOKIES`: Fetch cookies for current domain
   - `CLEAR_COOKIES`: Remove all cookies for domain

2. **Background → Content Script**: Uses `chrome.runtime.connect()` for:
   - Long-lived connection with port name "overlay"
   - Real-time cookie update notifications

**Why This Architecture?**
- **Security**: Content script runs in isolated world, cannot directly access cookies API
- **Performance**: Background script handles heavy operations, content script remains lightweight
- **Reliability**: Long-lived connection ensures real-time updates work consistently

### Event-Driven Cookie Updates

**Real-Time Update Mechanism:**
1. **Background Listener**: `chrome.cookies.onChanged` attached once cookie permission is granted
2. **Event Broadcasting**: Any cookie change triggers broadcast to all connected overlay ports
3. **Overlay Response**: Overlay automatically refreshes cookie list when updates are received

**Implementation Details:**
```javascript
// Background script
chrome.cookies.onChanged.addListener(() => {
  for (const port of overlayPorts) {
    try { port.postMessage({ type: "COOKIES_UPDATED" }); } catch {}
  }
});

// Overlay script
port.onMessage.addListener(async (msg) => {
  if (msg?.type === "COOKIES_UPDATED" && hasPermission) {
    await getCookies(); // Refresh cookie list
  }
});
```

**Benefits:**
- **Real-time**: Users see cookie changes immediately without manual refresh
- **Efficient**: Only updates when cookies actually change
- **User Experience**: Seamless monitoring of cookie modifications

### Cookie Detection Logic

The extension uses comprehensive domain matching to detect cookies:

1. **Exact Domain Match**: Cookies for the exact domain (e.g., `gu.icloudems.com`)
2. **Parent Domain Match**: Cookies for parent domains (e.g., `.icloudems.com`)
3. **Subdomain Match**: Cookies for subdomains of the current domain
4. **Wildcard Domain Match**: Cookies with wildcard domains that match the current domain

**Multi-Store Support:**
- Queries across all cookie stores to capture partitioned and profile-specific cookies
- Ensures complete cookie enumeration matching DevTools Application tab

## Security Analysis & Mitigations

### Cross-Site Scripting (XSS) Protection

**HTML Escaping:**
- All cookie values and metadata are HTML-escaped before rendering
- Prevents malicious cookie values from executing JavaScript in the overlay

```javascript
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
```

**Content Security Policy (CSP):**
- Overlay HTML includes strict CSP: `default-src 'self'; style-src 'self' 'unsafe-inline'`
- Prevents inline scripts and external resource loading
- Ensures only extension resources can be executed

### Isolated Execution Environment

**Extension Isolation:**
- Overlay runs in isolated iframe with `chrome-extension://` origin
- Web page JavaScript cannot access extension's execution context
- Sensitive cookie data never exposed to page's JavaScript environment

**Permission Isolation:**
- Cookie permissions are scoped to specific origins
- Extension cannot access cookies from domains user hasn't explicitly approved
- Revocation removes access immediately

### Secure Communication

**Message Validation:**
- All messages are validated for required fields before processing
- Error handling prevents crashes from malformed messages
- Async response handling with proper error boundaries

**Port Security:**
- Long-lived connections use specific port names for identification
- Port disconnection automatically removes from update broadcast list
- Prevents unauthorized access to cookie update notifications

### Error Handling & Graceful Degradation

**Permission Denial Handling:**
- Extension gracefully handles user permission denial
- UI clearly communicates current state and available actions
- "Try Again" functionality allows users to reconsider permission requests

**API Failure Recovery:**
- Cookie operations include comprehensive error handling
- Failed operations provide clear user feedback
- Extension remains functional even if individual operations fail

## Browser Compatibility

- Chrome 88+ (Manifest V3 support required)
- Other Chromium-based browsers (Edge, Brave, etc.)

## Privacy & Security

- The extension only accesses cookies when explicitly granted permission
- No data is collected or transmitted to external servers
- All operations are performed locally in the browser
- Permissions can be revoked at any time
- Cookie values are displayed but never logged or stored

## Development

### Prerequisites

- Google Chrome browser
- Basic knowledge of Chrome Extension development

### Local Development

1. Make changes to the source files
2. Reload the extension in `chrome://extensions/`
3. Test on various websites
4. Check the browser console for any errors

### Debugging

- Use Chrome DevTools to inspect the overlay
- Check the background script console in `chrome://extensions/`
- Monitor network requests and cookie changes

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is open source and available under the MIT License.

## Support

For issues, questions, or feature requests, please open an issue in the repository.
