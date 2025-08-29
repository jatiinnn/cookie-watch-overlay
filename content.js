
// content.js
// This script gets injected into every webpage and creates/manages the overlay iframe
// Think of it as the "bridge" between the webpage and our extension

(function() {
  // ============================================================================
  // VARIABLES TO KEEP TRACK OF STATE
  // ============================================================================
  let iframe;        // The overlay window that shows cookie information
  let visible = false;  // Whether the overlay is currently shown or hidden

  // ============================================================================
  // OVERLAY IFRAME CREATION
  // ============================================================================
  /**
   * Create the overlay iframe if it doesn't exist
   * This creates a small window that floats on top of the webpage
   */
  function createOverlayFrame() {
    // If we already have an iframe, don't create another one
    if (iframe) return iframe;
    
    // Create a new iframe element (like a mini webpage inside this webpage)
    iframe = document.createElement('iframe');
    iframe.id = 'cookie-watch-overlay-frame';
    
    // Set the source URL - this loads our overlay HTML file
    // We add query parameters to pass information about the current page
    iframe.src = chrome.runtime.getURL('overlay.html') + buildQuery();
    
    // ========================================================================
    // STYLING THE IFRAME - MAKE IT LOOK GOOD AND WORK PROPERLY
    // ========================================================================
    // Position it in the top-right corner of the screen
    iframe.style.position = 'fixed';
    iframe.style.top = '16px';
    iframe.style.right = '16px';
    iframe.style.width = '380px';      // Width of the overlay
    iframe.style.height = '520px';     // Height of the overlay
    iframe.style.border = '0';         // No border around the iframe
    
    // Make sure it appears on top of everything else on the page
    iframe.style.zIndex = '2147483647'; // Maximum z-index value
    
    // Add a nice shadow to make it look like it's floating
    iframe.style.boxShadow = '0 8px 24px rgba(0,0,0,0.2)';
    iframe.style.borderRadius = '12px'; // Rounded corners
    
    // Start hidden - user will show it by clicking extension icon
    iframe.style.display = 'none';
    
    // ========================================================================
    // RENDERING OPTIMIZATIONS - PREVENT TRANSPARENCY ISSUES
    // ========================================================================
    iframe.style.backgroundColor = '#ffffff'; // Explicit white background
    iframe.style.backdropFilter = 'none';    // Prevent backdrop blur issues
    iframe.style.transform = 'translateZ(0)'; // Force hardware acceleration
    iframe.style.willChange = 'transform';   // Optimize for animations
    iframe.style.contain = 'layout style paint'; // Improve rendering performance
    
    // ========================================================================
    // EVENT LISTENERS - KNOW WHEN IFRAME IS READY
    // ========================================================================
    // When iframe finishes loading, log success
    iframe.addEventListener('load', () => {
      console.log('Cookie Watch overlay iframe loaded successfully');
    });
    
    // If iframe fails to load, log the error
    iframe.addEventListener('error', (e) => {
      console.error('Cookie Watch overlay iframe failed to load:', e);
    });
    
    // Add the iframe to the webpage (but keep it hidden for now)
    document.documentElement.appendChild(iframe);
    return iframe;
  }

  // ============================================================================
  // QUERY PARAMETER BUILDING
  // ============================================================================
  /**
   * Build query parameters for the overlay URL
   * This passes information about the current page to the overlay
   */
  function buildQuery() {
    try {
      // Get the current page URL
      const url = location.href;
      
      // Parse the URL to extract useful information
      const u = new URL(url);
      
      // Create parameters to send to the overlay
      const params = new URLSearchParams({
        url,                    // Full URL of the current page
        domain: u.hostname,     // Domain name (e.g., "google.com")
        https: String(u.protocol === 'https:')  // Whether page uses HTTPS
      });
      
      // Return the query string (e.g., "?url=https://google.com&domain=google.com&https=true")
      return `?${params.toString()}`;
    } catch (e) {
      // If anything goes wrong building the query, just return empty string
      console.error('Failed to build query parameters:', e);
      return '';
    }
  }

  // ============================================================================
  // OVERLAY VISIBILITY TOGGLE
  // ============================================================================
  /**
   * Toggle overlay visibility - show it if hidden, hide it if shown
   */
  function toggle() {
    // Make sure we have an iframe to work with
    if (!iframe) createOverlayFrame();
    
    // Switch visibility state
    visible = !visible;
    
    if (visible) {
      // ========================================================================
      // SHOWING THE OVERLAY - SMOOTH FADE IN ANIMATION
      // ========================================================================
      // Show the iframe first (but make it invisible)
      iframe.style.display = 'block';
      iframe.style.opacity = '0';
      
      // Force a reflow to ensure the iframe is actually visible
      // This prevents animation glitches
      iframe.offsetHeight;
      
      // Add smooth fade-in animation
      iframe.style.transition = 'opacity 0.2s ease-in-out';
      iframe.style.opacity = '1';
      
      // ========================================================================
      // REFRESH DATA - GET LATEST PAGE INFORMATION
      // ========================================================================
      // Get the base URL for our overlay HTML file
      const base = chrome.runtime.getURL('overlay.html');
      // Build new source URL with current page info
      const newSrc = base + buildQuery();
      
      // Only update src if it's different to avoid unnecessary reloads
      if (iframe.src !== newSrc) {
        iframe.src = newSrc;
      }
      
      // Start checking for transparency issues
      startTransparencyCheck();
    } else {
      // ========================================================================
      // HIDING THE OVERLAY - SMOOTH FADE OUT ANIMATION
      // ========================================================================
      // Fade out the iframe
      iframe.style.transition = 'opacity 0.2s ease-in-out';
      iframe.style.opacity = '0';
      
      // After fade out completes, hide the iframe completely
      setTimeout(() => {
        if (iframe && !visible) {
          iframe.style.display = 'none';
        }
      }, 200);
      
      // Stop checking for transparency issues
      if (transparencyCheckInterval) {
        clearInterval(transparencyCheckInterval);
      }
    }
  }

  // ============================================================================
  // MESSAGE HANDLING FROM BACKGROUND SCRIPT
  // ============================================================================
  /**
   * Handle messages from background script
   * This is how the extension icon click gets to us
   */
  chrome.runtime.onMessage.addListener((msg) => {
    // If background script says "toggle overlay", do it
    if (msg?.type === 'TOGGLE_OVERLAY') {
      toggle();
    }
  });

  // ============================================================================
  // MESSAGE HANDLING FROM OVERLAY IFRAME
  // ============================================================================
  /**
   * Handle close requests from iframe overlay
   * When user clicks X button in overlay, it sends us a message
   */
  window.addEventListener('message', (event) => {
    try {
      const data = event && event.data;
      
      // If overlay is asking to close itself
      if (data && data.type === 'CLOSE_OVERLAY') {
        if (iframe) {
          // Fade out the iframe
          iframe.style.opacity = '0';
          
          // After fade out, hide it completely
          setTimeout(() => {
            if (iframe) iframe.style.display = 'none';
            visible = false;
          }, 200);
        }
        visible = false;
      }
    } catch (e) {
      console.error('Failed to handle overlay message:', e);
    }
  });

  // ============================================================================
  // TRANSPARENCY ISSUE DETECTION AND FIXING
  // ============================================================================
  /**
   * Force iframe refresh if it appears transparent
   * Sometimes iframes become "invisible" due to browser rendering issues
   */
  function forceIframeRefresh() {
    if (iframe && visible) {
      console.log('Forcing iframe refresh due to transparency issue');
      
      // Temporarily clear the source, then restore it
      // This forces the iframe to reload and fix rendering issues
      const currentSrc = iframe.src;
      iframe.src = '';
      setTimeout(() => {
        iframe.src = currentSrc;
      }, 50);
    }
  }

  // ========================================================================
  // AUTOMATIC TRANSPARENCY CHECKING
  // ========================================================================
  // Add a fallback mechanism for transparency issues
  let transparencyCheckInterval;
  
  function startTransparencyCheck() {
    // Clear any existing interval
    if (transparencyCheckInterval) clearInterval(transparencyCheckInterval);
    
    // Check every 500ms if the iframe is having rendering issues
    transparencyCheckInterval = setInterval(() => {
      if (visible && iframe) {
        // Check if iframe is visible but appears transparent
        const rect = iframe.getBoundingClientRect();
        
        if (rect.width > 0 && rect.height > 0) {
          // Iframe has dimensions but might be transparent
          // Force a refresh after a short delay
          setTimeout(forceIframeRefresh, 1000);
          clearInterval(transparencyCheckInterval);
        }
      }
    }, 500);
  }

})();
