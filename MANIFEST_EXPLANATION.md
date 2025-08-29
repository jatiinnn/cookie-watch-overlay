# Manifest.json Explanation

This file tells Chrome everything it needs to know about our extension. Think of it as the "ID card" for our extension.

## What Each Part Does:

### Basic Info
- **manifest_version: 3** - Uses the latest, most secure version of Chrome's extension system
- **name** - What users see in their extension list
- **version** - Current version number
- **description** - What the extension does

### Extension Icon
- **action** - What happens when user clicks the extension icon in toolbar
- **icons** - Different sized pictures for different places (toolbar, settings, etc.)

### Background Script
- **background** - A script that runs in the background, even when no websites are open
- This handles cookie operations and permission management

### Content Scripts
- **content_scripts** - Scripts that get injected into websites
- **matches: ["<all_urls>"]** - Run on ALL websites (needed to show overlay anywhere)
- **run_at: "document_end"** - Wait for page to fully load before running

### Permissions
- **permissions** - What the extension can ALWAYS do (no user prompt needed)
  - `activeTab` - Access to current tab when user clicks extension icon

- **optional_permissions** - What user can choose to allow/deny when needed
  - `cookies` - Read/write cookies (only requested when user wants to see cookies)

- **optional_host_permissions** - Which websites the extension can access
  - `<all_urls>` - All websites (needed for comprehensive cookie access)

### Web Accessible Resources
- **web_accessible_resources** - Files that websites are allowed to load
- This is needed so our overlay HTML/CSS/JS can be displayed in an iframe
