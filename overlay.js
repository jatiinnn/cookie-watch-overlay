// overlay.js (inside iframe)
// This script runs inside the overlay iframe and handles all the user interface logic
// It manages permissions, displays cookies, and communicates with the background script

(function () {
  // ============================================================================
  // DOM ELEMENT SELECTORS - QUICK WAYS TO FIND HTML ELEMENTS
  // ============================================================================
  // $ is a shortcut function to find elements by their ID or CSS selector
  const $ = (sel) => document.querySelector(sel);
  
  // ============================================================================
  // GET INFORMATION FROM THE URL PARAMETERS
  // ============================================================================
  // When the overlay loads, it gets information about the current page via URL parameters
  const urlParams = new URLSearchParams(location.search);
  const pageUrl = urlParams.get("url") || "";        // Full URL of the current page
  const domain = urlParams.get("domain") || "";      // Domain name (e.g., "google.com")
  const isHttps = urlParams.get("https") === "true"; // Whether page uses HTTPS
  
  // Parse the URL to get more information
  const url = new URL(pageUrl);
  const originPattern = `${url.origin}/*`;  // Pattern for requesting permissions
  
  // ============================================================================
  // BUILD PERMISSION PATTERNS FOR DIFFERENT DOMAIN LEVELS
  // ============================================================================
  /**
   * Create different permission patterns to access cookies at various domain levels
   * This ensures we can see cookies for the current site AND its subdomains
   */
  function buildOriginPatterns(u) {
    try {
      const hostname = u.hostname || '';
      const parts = hostname.split('.');
      // Get the base domain (e.g., from "www.google.com" get "google.com")
      const base = parts.length >= 2 ? parts.slice(-2).join('.') : hostname;
      const schemes = ['https', 'http'];
      const patterns = [];
      
      // Prefer wider scopes first so one approval grants comprehensive access
      // Pattern 1: *.base.com/* (covers all subdomains)
      for (const scheme of schemes) {
        patterns.push(`${scheme}://*.${base}/*`);
      }
      // Pattern 2: base.com/* (covers the main domain)
      for (const scheme of schemes) {
        patterns.push(`${scheme}://${base}/*`);
      }
      // Pattern 3: exact origin (e.g., https://www.google.com/*)
      patterns.push(`${u.origin}/*`);
      
      // Remove duplicates while preserving order
      return Array.from(new Set(patterns));
    } catch { 
      // If anything goes wrong, just return the basic pattern
      return [`${u.origin}/*`]; 
    }
  }
  const originPatterns = buildOriginPatterns(url);

  // ============================================================================
  // FIND ALL THE HTML ELEMENTS WE NEED TO WORK WITH
  // ============================================================================
  const urlValue = $("#urlValue");           // Where to show the page URL
  const domainValue = $("#domainValue");     // Where to show the domain name
  const httpsValue = $("#httpsValue");       // Where to show HTTPS status
  const cookieBtn = $("#cookieBtn");         // Main button for cookie operations
  const tryAgainBtn = $("#tryAgainBtn");     // Button to retry permission request
  const grantNote = $("#grantNote");         // Text explaining current permission state
  const statusEl = $("#status");             // Status message area
  const cookieListEl = $("#cookieList");     // Where to show the list of cookies
  const liveBadge = $("#liveBadge");         // "LIVE" badge showing real-time updates
  const bonusRow = $("#bonusRow");           // Extra buttons (revoke, clear)
  const revokeBtn = $("#revokeBtn");         // Button to remove permission
  const clearBtn = $("#clearBtn");           // Button to delete all cookies
  const closeBtn = $("#closeBtn");           // X button to close overlay

  // ============================================================================
  // VARIABLES TO KEEP TRACK OF STATE
  // ============================================================================
  let hasPermission = false;    // Whether user has given us permission to access cookies
  let subscribed = false;       // Whether we're listening for cookie updates
  let showCookiesEnabled = false; // Whether we can show cookies right now
  const port = chrome.runtime.connect({ name: "overlay" }); // Connection to background script

  // ============================================================================
  // SET UP THE INITIAL PAGE INFORMATION
  // ============================================================================
  // Display the current page information in the overlay
  urlValue.textContent = pageUrl;
  domainValue.textContent = domain;
  httpsValue.textContent = isHttps ? "Yes" : "No";

  // ============================================================================
  // CLOSE BUTTON FUNCTIONALITY
  // ============================================================================
  /**
   * Close overlay – notify parent page to hide iframe
   * When user clicks X, we tell the parent page to hide this overlay
   */
  closeBtn.addEventListener("click", () => {
    try { 
      // Send message to parent page saying "please close me"
      window.parent.postMessage({ type: "CLOSE_OVERLAY" }, "*"); 
    } catch (e) {
      console.error('Failed to close overlay:', e);
    }
  });

  // ============================================================================
  // COOKIE DISPLAY FUNCTIONS
  // ============================================================================
  /**
   * Show cookies in the user interface
   * This takes the cookie data and makes it look nice in the overlay
   */
  function renderCookies(cookies) {
    if (!cookies || cookies.length === 0) {
      // No cookies to show
      cookieListEl.classList.add("empty");
      cookieListEl.textContent = "No cookies for this domain.";
      liveBadge.classList.add("hidden");
      return;
    }
    
    // Clear any existing content and prepare to show cookies
    cookieListEl.classList.remove("empty");
    cookieListEl.innerHTML = "";
    
    // Update live badge to show how many cookies we found
    liveBadge.textContent = `LIVE (${cookies.length})`;
    liveBadge.classList.remove("hidden");
    
    // Create a display item for each cookie
    for (const c of cookies) {
      const item = document.createElement("div");
      item.className = "cookie-item";
      
      // Show cookie name, domain, path, security settings, and value
      item.innerHTML = `
        <div class="cookie-name">${escapeHtml(c.name)}</div>
        <div class="cookie-meta">
          Domain: ${escapeHtml(c.domain)} | Path: ${c.path || "/"} | Secure: ${c.secure} | HttpOnly: ${c.httpOnly} | SameSite: ${escapeHtml(c.sameSite || "")} | Expires: ${c.expirationDate ? new Date(c.expirationDate*1000).toISOString() : "session"}
        </div>
        <div class="cookie-meta">Value: ${escapeHtml(c.value || "")}</div>
      `;
      
      // Add this cookie to the list
      cookieListEl.appendChild(item);
    }
  }

  // ============================================================================
  // SECURITY FUNCTIONS
  // ============================================================================
  /**
   * Make text safe to display in HTML
   * This prevents malicious cookie values from running JavaScript code
   */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")    // & becomes &amp;
      .replace(/</g, "&lt;")     // < becomes &lt;
      .replace(/>/g, "&gt;")     // > becomes &gt;
      .replace(/"/g, "&quot;")   // " becomes &quot;
      .replace(/'/g, "&#039;");  // ' becomes &#039;
  }

  // ============================================================================
  // PERMISSION MANAGEMENT FUNCTIONS
  // ============================================================================
  /**
   * Check what permissions we currently have and update the interface accordingly
   */
  async function refreshPermissionState() {
    try {
      // Ask background script "do we have permission to access cookies?"
      const res = await chrome.runtime.sendMessage({ type: "HAS_PERMISSION", originPattern, originPatterns });
      hasPermission = !!res?.has;
      
      // Update button text based on permission status
      cookieBtn.textContent = hasPermission ? "Show Cookies" : "Grant Cookie Access";
      
      if (hasPermission) {
        // We have permission - show advanced options
        cookieBtn.disabled = false;
        bonusRow.classList.remove("hidden");
        tryAgainBtn.classList.add("hidden");
        cookieBtn.textContent = "Show Cookies";
        grantNote.textContent = "Cookie access granted. Click to view cookies.";
        // Don't automatically fetch cookies - wait for user to click
      } else {
        // No permission yet - hide advanced options
        cookieBtn.disabled = false;
        bonusRow.classList.add("hidden");
        cookieListEl.innerHTML = "No cookies loaded yet.";
        cookieListEl.classList.add("empty");
        liveBadge.classList.add("hidden");
        showCookiesEnabled = false;
        subscribed = false;
        tryAgainBtn.classList.add("hidden");
        grantNote.textContent = "We only request access for this domain, when you ask.";
      }
    } catch (e) {
      console.error('Failed to refresh permission state:', e);
      setStatus("Failed to check permissions.");
    }
  }

  /**
   * Ask user for permission to access cookies
   */
  function requestPermission() {
    return new Promise((resolve) => {
      // Send message to background script asking for permission
      chrome.runtime.sendMessage(
        { type: "REQUEST_PERMISSION", originPattern, originPatterns },
        (resp) => resolve(resp)
      );
    });
  }

  // ============================================================================
  // COOKIE OPERATIONS
  // ============================================================================
  /**
   * Get cookies from the current domain and display them
   */
  async function getCookies() {
    try {
      // Ask background script for cookies
      const res = await chrome.runtime.sendMessage({ type: "GET_COOKIES", url: pageUrl });
      if (res?.ok) {
        // Display the cookies we received
        renderCookies(res.cookies);
        liveBadge.classList.remove("hidden");
        // Start listening for cookie updates
        ensureSubscribed();
        setStatus("");
      } else {
        setStatus("Failed to fetch cookies.");
      }
    } catch (e) {
      console.error('Failed to get cookies:', e);
      setStatus("Failed to fetch cookies.");
    }
  }

  /**
   * Remove our permission to access cookies
   */
  async function revokePermission() {
    try {
      // Ask background script to remove our permission
      const res = await chrome.runtime.sendMessage({ type: "REVOKE_PERMISSION", originPattern, originPatterns });
      if (res?.removed) {
        // Permission was removed - update interface
        hasPermission = false;
        showCookiesEnabled = false;
        cookieBtn.textContent = "Grant Cookie Access";
        cookieBtn.disabled = false;
        cookieListEl.innerHTML = "No cookies loaded yet.";
        cookieListEl.classList.add("empty");
        liveBadge.classList.add("hidden");
        setStatus("Permission revoked.");
        bonusRow.classList.add("hidden");
        grantNote.textContent = "We only request access for this domain, when you ask.";
        tryAgainBtn.classList.add("hidden");
      } else {
        setStatus("Could not revoke permission.");
      }
    } catch (e) {
      console.error('Failed to revoke permission:', e);
      setStatus("Could not revoke permission.");
    }
  }

  /**
   * Delete all cookies for the current domain
   */
  async function clearCookies() {
    try {
      setStatus("Clearing...");
      // Ask background script to clear cookies
      const res = await chrome.runtime.sendMessage({ type: "CLEAR_COOKIES", url: pageUrl });
      if (res?.ok) {
        // Cookies were cleared - update interface
        cookieListEl.innerHTML = "All cookies cleared.";
        cookieListEl.classList.add("empty");
        liveBadge.classList.add("hidden");
        setStatus("Cookies cleared.");
        showCookiesEnabled = true;
        cookieBtn.disabled = false;
      } else {
        setStatus("Failed to clear cookies.");
      }
    } catch (e) {
      console.error('Failed to clear cookies:', e);
      setStatus("Failed to clear cookies.");
    }
  }

  // ============================================================================
  // UTILITY FUNCTIONS
  // ============================================================================
  /**
   * Show a message to the user in the status area
   */
  function setStatus(msg) {
    statusEl.textContent = msg || "";
  }

  /**
   * Make sure we're listening for cookie updates from the background script
   */
  function ensureSubscribed() {
    if (subscribed) return;
    try {
      // Tell background script we want to hear about cookie changes
      port.postMessage({ type: "SUBSCRIBE", url: pageUrl });
      subscribed = true;
    } catch (e) {
      console.error('Failed to subscribe to cookie updates:', e);
    }
  }

  // ============================================================================
  // BUTTON EVENT HANDLERS
  // ============================================================================
  // Main cookie button - handles both permission requests and cookie display
  cookieBtn.addEventListener("click", async () => {
    if (!hasPermission) {
      // We don't have permission yet - ask for it
      cookieBtn.textContent = "Requesting...";
      try {
        const resp = await requestPermission();
        if (resp?.granted) {
          // Permission granted - update interface
          hasPermission = true;
          cookieBtn.textContent = "Show Cookies";
          cookieBtn.disabled = false;
          bonusRow.classList.remove("hidden");
          grantNote.textContent = "Cookie access granted. Click to view cookies.";
          // Don't automatically fetch cookies - wait for user to click
        } else {
          // Permission denied - show retry option
          cookieBtn.textContent = "Access Denied";
          cookieBtn.disabled = true;
          tryAgainBtn.classList.remove("hidden");
          bonusRow.classList.add("hidden");
          grantNote.textContent = "Permission denied. Click 'Try Again' to request access.";
        }
      } catch (e) {
        console.error('Failed to request permission:', e);
        cookieBtn.textContent = "Grant Cookie Access";
        setStatus("Failed to request permission.");
      }
      return;
    }
    
    // We have permission - get and display cookies
    await getCookies();
  });

  // Revoke permission button
  revokeBtn.addEventListener("click", revokePermission);
  
  // Clear cookies button
  clearBtn.addEventListener("click", clearCookies);
  
  // Try again button (when permission was denied)
  tryAgainBtn.addEventListener("click", async () => {
    cookieBtn.textContent = "Requesting...";
    tryAgainBtn.classList.add("hidden");
    cookieBtn.disabled = true;
    
    // Try requesting permission again
    const resp = await requestPermission();
    if (resp?.granted) {
      // Permission granted this time
      hasPermission = true;
      cookieBtn.textContent = "Show Cookies";
      cookieBtn.disabled = false;
      bonusRow.classList.remove("hidden");
      grantNote.textContent = "Cookie access granted. Click to view cookies.";
    } else {
      // Still denied
      cookieBtn.textContent = "Access Denied";
      cookieBtn.disabled = true;
      tryAgainBtn.classList.remove("hidden");
      grantNote.textContent = "Permission denied. Click 'Try Again' to request access.";
    }
  });

  // ============================================================================
  // REAL-TIME COOKIE UPDATES
  // ============================================================================
  // Listen for messages from background script about cookie changes
  port.onMessage.addListener(async (msg) => {
    // If cookies changed and we're currently showing cookies, refresh the list
    if (msg?.type === "COOKIES_UPDATED" && hasPermission && !cookieListEl.classList.contains("empty")) {
      await getCookies();
    }
  });

  // ============================================================================
  // INITIALIZATION
  // ============================================================================
  // When the overlay loads, set up the initial state
  (async function init() {
    await refreshPermissionState();
    setStatus("");
  })();

  // ============================================================================
  // LOAD COMPLETION HANDLING
  // ============================================================================
  // Simple test to ensure the overlay is loading properly
  window.addEventListener('load', () => {
    console.log('Cookie Watch overlay loaded successfully');
    // Force a repaint to ensure visibility
    document.body.style.display = 'none';
    document.body.offsetHeight; // Force reflow
    document.body.style.display = '';
  });
})();
