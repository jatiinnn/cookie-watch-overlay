// background.js (MV3 service worker)
// This script runs in the background and handles all the heavy lifting for our extension
// It manages permissions, talks to Chrome's cookie system, and keeps track of connected overlays

// ============================================================================
// EXTENSION ICON CLICK HANDLER
// ============================================================================
// When user clicks the extension icon in the toolbar, this function runs
chrome.action.onClicked.addListener((tab) => {
  // Make sure we have a valid tab to work with
  if (!tab?.id) return;
  
  try {
    // Send a message to the content script saying "show/hide the overlay"
    chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_OVERLAY" }, () => {
      // If there's an error (like page can't receive messages), just ignore it
      // This happens on special pages like chrome://, PDFs, or pages that aren't loaded yet
      void chrome.runtime.lastError;
    });
  } catch {
    // If anything goes wrong, just ignore it and don't crash
  }
});

// ============================================================================
// OVERLAY CONNECTION MANAGEMENT
// ============================================================================
// Keep track of all overlay windows that are currently open
// This lets us send cookie updates to all of them at once
const overlayPorts = new Set();
let cookieChangeListenerAttached = false;

// When an overlay connects to us, add it to our list
chrome.runtime.onConnect.addListener((port) => {
  // Only accept connections from our overlay
  if (port.name !== "overlay") return;
  
  // Add this overlay to our list
  overlayPorts.add(port);
  
  // When overlay disconnects (user closes it), remove it from our list
  port.onDisconnect.addListener(() => overlayPorts.delete(port));
});

// ============================================================================
// COOKIE CHANGE LISTENER SETUP
// ============================================================================
/**
 * Set up a listener for cookie changes, but only if we have permission
 * This function runs when we need to start watching for cookie updates
 */
async function maybeAttachCookieChangeListener() {
  // Don't set up the listener twice
  if (cookieChangeListenerAttached) return;
  
  try {
    // Check if user has given us permission to access cookies
    const hasCookiesPerm = await chrome.permissions.contains({ permissions: ["cookies"] });
    
    // Make sure Chrome's cookie API is available
    const hasApi = typeof chrome !== 'undefined' && chrome && chrome.cookies && chrome.cookies.onChanged && typeof chrome.cookies.onChanged.addListener === 'function';
    
    if (hasCookiesPerm && hasApi) {
      // Set up a listener that runs whenever ANY cookie changes
      chrome.cookies.onChanged.addListener(() => {
        // Tell all open overlays that cookies have changed
        for (const port of overlayPorts) {
          try { 
            port.postMessage({ type: "COOKIES_UPDATED" }); 
          } catch {
            // If overlay is broken, just ignore it
          }
        }
      });
      
      // Mark that we've set up the listener
      cookieChangeListenerAttached = true;
    }
  } catch {
    // If anything goes wrong, just ignore it
  }
}

// Try to set up cookie listener when extension starts (in case permission was already granted)
maybeAttachCookieChangeListener();

// ============================================================================
// COOKIE RELEVANCE CHECKING
// ============================================================================
/**
 * Check if a cookie belongs to the website we're looking at
 * This is important because we want to show cookies for the current site AND its subdomains
 */
function isCookieRelevant(cookie, domain) {
  // Case 1: Exact match - cookie.domain exactly matches our current domain
  if (cookie.domain === domain) return true;
  
  // Case 2: Parent domain match - cookie is for a parent domain (like .google.com)
  if (domain.includes('.') && cookie.domain === `.${domain.split('.').slice(-2).join('.')}`) return true;
  
  // Case 3: Subdomain match - cookie is for a subdomain of our current domain
  if (cookie.domain && !cookie.domain.startsWith('.') && (domain === cookie.domain || domain.endsWith(`.${cookie.domain}`))) return true;
  
  // Case 4: Wildcard domain match - cookie is for *.domain.com and we're on subdomain.domain.com
  if (cookie.domain && cookie.domain.startsWith('.') && domain.endsWith(cookie.domain.substring(1))) return true;
  
  // If none of the above match, this cookie isn't relevant
  return false;
}

// ============================================================================
// DUPLICATE COOKIE REMOVAL
// ============================================================================
/**
 * Remove duplicate cookies based on name, domain, and path
 * Sometimes the same cookie appears multiple times, and we don't want to show duplicates
 */
function removeDuplicateCookies(cookies) {
  const seen = new Set();
  return cookies.filter(cookie => {
    // Create a unique key for each cookie
    const key = `${cookie.name}-${cookie.domain}-${cookie.path}`;
    
    // If we've seen this cookie before, filter it out
    if (seen.has(key)) return false;
    
    // Mark this cookie as seen
    seen.add(key);
    return true;
  });
}

// ============================================================================
// MESSAGE HANDLING SYSTEM
// ============================================================================
// This is the main communication hub - overlays send messages here, and we respond
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Handle each message type in a separate async function
  (async () => {
    try {
      switch (message?.type) {
        
        // ========================================================================
        // PERMISSION CHECKING
        // ========================================================================
        case "HAS_PERMISSION": {
          // Overlay is asking "do we have permission to access cookies?"
          const patterns = Array.isArray(message.originPatterns) && message.originPatterns.length
            ? message.originPatterns
            : [message.originPattern];
          
          let has = false;
          // Check each permission pattern - if ANY work, we have permission
          for (const pat of patterns) {
            const ok = await chrome.permissions.contains({ 
              permissions: ["cookies"], 
              origins: [pat] 
            });
            if (ok) { 
              has = true; 
              break; 
            }
          }
          
          // Send back whether we have permission or not
          sendResponse({ has: Boolean(has) });
          break;
        }
        
        // ========================================================================
        // PERMISSION REQUESTING
        // ========================================================================
        case "REQUEST_PERMISSION": {
          // Overlay is asking "can we please have permission to access cookies?"
          const patterns = Array.isArray(message.originPatterns) && message.originPatterns.length
            ? message.originPatterns
            : [message.originPattern];
          
          // First, try requesting all patterns at once (more efficient)
          let granted = false;
          try {
            granted = await chrome.permissions.request({ 
              permissions: ["cookies"], 
              origins: patterns 
            });
          } catch {
            // If that fails, fall back to asking one by one
          }
          
          // If user didn't grant the full set, try asking one-by-one in priority order
          if (!granted) {
            for (const pat of patterns) {
              try {
                const ok = await chrome.permissions.request({ 
                  permissions: ["cookies"], 
                  origins: [pat] 
                });
                if (ok) { 
                  granted = true; 
                  break; 
                }
              } catch {
                // If this pattern fails, try the next one
              }
            }
          }
          
          // If we got permission, set up cookie change listener
          if (granted) {
            await maybeAttachCookieChangeListener();
          }
          
          // Tell overlay whether permission was granted
          sendResponse({ granted: Boolean(granted) });
          break;
        }
        
        // ========================================================================
        // PERMISSION REVOKING
        // ========================================================================
        case "REVOKE_PERMISSION": {
          // Overlay is asking "please remove our cookie access permission"
          const patterns = Array.isArray(message.originPatterns) && message.originPatterns.length
            ? message.originPatterns
            : [message.originPattern];
          
          let removed = false;
          // Try to remove permissions for each pattern
          for (const pat of patterns) {
            try {
              const ok = await chrome.permissions.remove({ origins: [pat] });
              if (ok) { 
                removed = true; 
              }
            } catch {
              // If this pattern fails, try the next one
            }
          }
          
          // If we couldn't remove specific patterns, try removing cookies permission entirely
          if (!removed) {
            try { 
              removed = await chrome.permissions.remove({ permissions: ["cookies"] }); 
            } catch {}
          }
          
          // Tell overlay whether permission was removed
          sendResponse({ removed: Boolean(removed) });
          break;
        }
        
        // ========================================================================
        // COOKIE FETCHING
        // ========================================================================
        case "GET_COOKIES": {
          // Overlay is asking "show us all cookies for this website"
          const url = new URL(message.url);
          const domain = url.hostname;
          
          // Build different ways to search for cookies
          const parts = domain.split('.');
          const base = parts.length >= 2 ? parts.slice(-2).join('.') : domain;
          const variants = Array.from(new Set([
            { url: message.url },           // Cookies for the exact URL
            { domain },                     // Cookies for the exact domain
            { domain: base },               // Cookies for the base domain (e.g., google.com)
            { domain: `.${domain}` },       // Cookies for .domain.com
            { domain: `.${base}` },         // Cookies for .base.com
          ]));
          
          // Get cookies from all cookie stores (some cookies are stored separately)
          let stores = [];
          try { 
            stores = await chrome.cookies.getAllCookieStores(); 
          } catch {}
          const storeIds = stores && stores.length ? stores.map(s => s.id) : [undefined];
          
          // Query for cookies using each variant and each store
          const queries = [];
          for (const storeId of storeIds) {
            for (const v of variants) {
              const q = { ...v };
              if (storeId !== undefined) q.storeId = storeId;
              queries.push(chrome.cookies.getAll(q).catch(() => []));
            }
          }
          
          // Wait for all queries to complete
          const results = await Promise.all(queries);
          const allCookies = results.flat();
          
          // Filter to only show relevant cookies and remove duplicates
          const relevantCookies = allCookies.filter(cookie => isCookieRelevant(cookie, domain));
          const uniqueCookies = removeDuplicateCookies(relevantCookies);
          
          // Send cookies back to overlay
          sendResponse({ ok: true, cookies: uniqueCookies });
          break;
        }
        
        // ========================================================================
        // COOKIE CLEARING
        // ========================================================================
        case "CLEAR_COOKIES": {
          // Overlay is asking "delete all cookies for this website"
          const url = new URL(message.url);
          const domain = url.hostname;
          
          // Get all cookies and filter for relevant ones
          const allCookies = await chrome.cookies.getAll({});
          const relevantCookies = allCookies.filter(cookie => isCookieRelevant(cookie, domain));
          
          // Remove each relevant cookie
          await Promise.all(relevantCookies.map(c => {
            // Figure out the right URL to use for removal
            const scheme = c.secure ? 'https' : 'http';  // Use https for secure cookies, http for others
            const host = (c.domain || '').startsWith('.') ? c.domain.substring(1) : c.domain;  // Remove leading dot
            const path = c.path || '/';  // Use root path if none specified
            const removalUrl = `${scheme}://${host}${path}`;
            
            // Try to remove the cookie, ignore errors
            return chrome.cookies.remove({ 
              url: removalUrl, 
              name: c.name 
            }).catch(() => undefined);
          }));
          
          // Tell overlay that cookies were cleared
          sendResponse({ ok: true });
          break;
        }
        
        // ========================================================================
        // UNKNOWN MESSAGE TYPE
        // ========================================================================
        default:
          // If we get a message type we don't recognize, just ignore it
          break;
      }
    } catch (e) {
      // If anything goes wrong, send back an error message
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  
  // Return true to indicate we'll send a response asynchronously
  return true;
});
