// background service worker: listen for request/response headers and store per-tab data
console.log('🚀 Background script loaded and running');

function safeParse(value) {
  try {
    return JSON.parse(value);
  } catch (e) {
    return value;
  }
}

function saveAndNotify(tabId, partial) {
  if (tabId < 0) return;
  const key = `tab_${tabId}`;
  chrome.storage.local.get([key], (res) => {
    const cur = res[key] || {};
    const updated = Object.assign({}, cur, partial);
    const obj = {};
    obj[key] = updated;
    chrome.storage.local.set(obj, () => {
      chrome.runtime.sendMessage({ type: 'headerUpdate', tabId, data: updated });
    });
  });
}

// Store request information for CORS checking
let requestInfo = {};

// Store tab URLs to get page origin
let tabUrls = {};

// Track reported CORS errors to avoid duplicates
let reportedCorsErrors = new Set();

// Track tab updates to get page origin
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    try {
      tabUrls[tabId] = new URL(changeInfo.url).origin;
      
      // Clear CORS error tracking for this tab on navigation/reload
      // This ensures CORS warnings show on every page load
      const keysToDelete = [];
      reportedCorsErrors.forEach(key => {
        if (key.startsWith(`${tabId}:`)) {
          keysToDelete.push(key);
        }
      });
      keysToDelete.forEach(key => reportedCorsErrors.delete(key));
      if (keysToDelete.length > 0) {
      }
    } catch (e) {
    }
  }
});

// Get initial tab URLs
chrome.tabs.query({}, (tabs) => {
  tabs.forEach(tab => {
    if (tab.url) {
      try {
        tabUrls[tab.id] = new URL(tab.url).origin;
      } catch (e) {
      }
    }
  });
});

// Track all requests to detect cross-origin ones
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    const tabId = details.tabId;
    if (tabId < 0) return;
    
    // Store basic request info with page origin from tab
    requestInfo[details.requestId] = {
      url: details.url,
      method: details.method,
      type: details.type, // Request type: xmlhttprequest, script, stylesheet, etc.
      tabId: tabId,
      pageOrigin: tabUrls[tabId], // Get origin from tab URL
      timestamp: Date.now()
    };
  },
  { urls: ['<all_urls>'] }
);

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    const tabId = details.tabId;
    if (tabId < 0) return;
    const headers = details.requestHeaders || [];
    
    // Log all headers for debugging (only for first few requests)
    if (Math.random() < 0.1) { // Log 10% of requests to avoid spam
    }
    
    const tokenH = headers.find((h) => h.name.toLowerCase() === 'x-usertoken');
    const originH = headers.find((h) => h.name.toLowerCase() === 'origin');
    const hostH = headers.find((h) => h.name.toLowerCase() === 'host');
    
    // Extract host from URL as fallback since Host header may not be accessible
    let requestHost;
    try {
      requestHost = new URL(details.url).hostname;
    } catch (e) {
    }
    
    // Update request info with origin header if present (overrides tab origin)
    if (requestInfo[details.requestId] && originH) {
      requestInfo[details.requestId].pageOrigin = originH.value;
      requestInfo[details.requestId].hasOriginHeader = true; // Mark as true CORS request
    }
    
    if (tokenH) {
      const val = safeParse(tokenH.value);
      saveAndNotify(tabId, { userToken: val });
    }
    if (originH) {
      const val = safeParse(originH.value);
      saveAndNotify(tabId, { origin: val });
    }
    // Use Host header if available, otherwise use hostname from URL
    const hostValue = hostH ? hostH.value : requestHost;
    if (hostValue) {
      const val = safeParse(hostValue);
      saveAndNotify(tabId, { host: val });
    }
    
    // Check if pageOrigin and baseUrl are different (custom URL implementation check)
    // Get stored baseUrl to compare with pageOrigin
    const key = `tab_${tabId}`;
    chrome.storage.local.get([key], (res) => {
      const tabData = res[key];
      
      // Use host as baseUrlHostname if baseUrl not extracted yet
      const baseUrlHostname = tabData?.baseUrlHostname || tabData?.host;
      
      if (!tabData || !baseUrlHostname) {
        return;
      }
      
      try {
        let pageOriginHostname;
        
        if (originH) {
          // Use Origin header if present (cross-origin requests)
          pageOriginHostname = new URL(originH.value).hostname;
        } else if (tabUrls[tabId]) {
          // Fallback to tab URL for same-origin requests
          pageOriginHostname = new URL(tabUrls[tabId]).hostname;
        }
        
        // baseUrlHostname is already set above (line 167) as fallback to host
        
        if (pageOriginHostname && baseUrlHostname) {
          // If they match, it means custom URL IS implemented
          if (pageOriginHostname === baseUrlHostname) {
            // Send customUrlStatus message (custom URL IS implemented)
            const pageOriginFull = originH ? originH.value : tabUrls[tabId];
            chrome.runtime.sendMessage({
              type: 'customUrlStatus',
              implemented: true,
              details: {
                pageOrigin: pageOriginFull,
                baseUrl: tabData.baseUrl || `https://${baseUrlHostname}`
              },
              tabId: tabId
            });
          } else {
            // Send customUrlStatus message (custom URL NOT implemented)
            const pageOriginFull = originH ? originH.value : tabUrls[tabId];
            chrome.runtime.sendMessage({
              type: 'customUrlStatus',
              implemented: false,
              details: {
                pageOrigin: pageOriginFull,
                baseUrl: tabData.baseUrl || `https://${baseUrlHostname}`
              },
              tabId: tabId
            });
          }
        }
      } catch (e) {
      }
    });
  },
  { urls: ['<all_urls>'] },
  ['requestHeaders']
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('📨 Background received message:', message.type, 'from tab:', sender.tab?.id || message.tabId);
  
  // Handle baseUrlExtracted message from content script
  if (message.type === 'baseUrlExtracted') {
    const tabId = sender.tab?.id || message.tabId;
    if (tabId && message.baseUrl) {
      try {
        const baseUrlHostname = new URL(message.baseUrl).hostname;
        console.log('🏛️ Base URL extracted for tab', tabId, ':', message.baseUrl, '(hostname:', baseUrlHostname, ')');
        saveAndNotify(tabId, { baseUrl: message.baseUrl, baseUrlHostname: baseUrlHostname });
        
        // Check for custom URL implementation immediately
        const pageUrl = sender.tab?.url;
        if (pageUrl) {
          try {
            const pageOriginHostname = new URL(pageUrl).hostname;
            
            if (pageOriginHostname === baseUrlHostname) {
              chrome.runtime.sendMessage({
                type: 'customUrlStatus',
                implemented: true,
                details: {
                  pageOrigin: pageUrl,
                  baseUrl: message.baseUrl
                },
                tabId: tabId
              });
            } else {
              chrome.runtime.sendMessage({
                type: 'customUrlStatus',
                implemented: false,
                details: {
                  pageOrigin: pageUrl,
                  baseUrl: message.baseUrl
                },
                tabId: tabId
              });
            }
          } catch (e) {
          }
        }
        
        sendResponse({ success: true });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    } else {
      sendResponse({ success: false });
    }
    return true;
  }
  
  // Handle getCurrent message to retrieve stored tab data
  if (message.type === 'getCurrent') {
    const tabId = message.tabId;
    if (tabId) {
      const key = `tab_${tabId}`;
      chrome.storage.local.get([key], (res) => {
        sendResponse({ data: res[key] || null });
      });
      return true; // Allows async response
    } else {
      sendResponse({ data: null });
    }
  }
});
function detectCORS(details) {
  const tabId = details.tabId;
  if (tabId < 0) return;
  
  const reqInfo = requestInfo[details.requestId];
  if (!reqInfo) {
    console.log('⚠️ detectCORS: No request info for', details.requestId);
    return;
  }
  
  const pageOrigin = reqInfo.pageOrigin;
  if (!pageOrigin) {
    console.log('⚠️ detectCORS: No page origin for request', details.url);
    return;
  }
  
  // Skip WebSocket requests (they don't use CORS)
  if (details.url.startsWith('ws://') || details.url.startsWith('wss://')) {
    return;
  }
  
  const requestUrl = new URL(details.url);
  const requestOrigin = requestUrl.origin;
  const requestHost = requestUrl.hostname;
  
  // Skip OPTIONS requests (handled by checkPreflightCORS)
  if (reqInfo.method === 'OPTIONS') return;
  
  // Skip navigation and document requests - these don't need CORS
  const nonCorsTypes = ['main_frame', 'sub_frame', 'navigation'];
  if (nonCorsTypes.includes(reqInfo.type)) {
    console.log('⚠️ detectCORS: Navigation/document request, skipping:', reqInfo.type);
    return;
  }
  
  // Skip specific URLs that don't need CORS
  const skipUrls = ['/now/nav/ui', '/amb/connect', '/amb/disconnect', '/amb/'];
  if (skipUrls.some(url => details.url.includes(url))) {
    console.log('⚠️ detectCORS: Non-CORS URL, skipping:', details.url);
    return;
  }
  
  // Get base URL from storage to check if request is going TO the base URL
  const key = `tab_${tabId}`;
  chrome.storage.local.get([key], (res) => {
    const tabData = res[key];
    const baseUrlHostname = tabData?.baseUrlHostname;
    
    if (!baseUrlHostname) {
      console.log('⚠️ detectCORS: No base URL set for tab', tabId, '- skipping CORS detection');
      return;
    }
    
    console.log('🔍 detectCORS: Base URL hostname:', baseUrlHostname, '| Request hostname:', requestHost);
    
    // Only detect CORS if the request is going TO the base URL
    if (requestHost !== baseUrlHostname) {
      console.log('⚠️ detectCORS: Request not to base URL, skipping');
      return;
    }
    
    // Check if this is actually cross-origin (page origin different from base URL)
    let pageHostname;
    try {
      const pageUrl = new URL(pageOrigin);
      pageHostname = pageUrl.hostname;
    } catch (e) {
      console.log('⚠️ detectCORS: Invalid page origin:', pageOrigin, '- skipping');
      return;
    }
    
    console.log('🔍 detectCORS: Comparing hostnames - Page:', pageHostname, 'vs Base:', baseUrlHostname);
    
    if (pageHostname === baseUrlHostname) {
      console.log('⚠️ detectCORS: Same-domain request (page and request both on base URL), skipping');
      return;
    }
    
    console.log('✅ detectCORS: Cross-origin request detected! Page:', pageOrigin, '→ Request:', requestOrigin);
    console.log('🎯 detectCORS: Request IS to base URL from different origin! Checking for CORS...');
    
    // Send URL mismatch notification
    chrome.runtime.sendMessage({
      type: 'urlMismatch',
      details: {
        pageOrigin: pageOrigin,
        requestOrigin: requestOrigin,
        url: details.url
      },
      tabId: tabId
    });
    
    const responseHeaders = details.responseHeaders || [];
    const statusCode = details.statusCode;
    
    console.log('🔍 detectCORS: Status code:', statusCode, 'for URL:', details.url);
    
    // Skip redirects - they don't need CORS headers
    if (statusCode >= 300 && statusCode < 400) {
      console.log('✅ detectCORS: Skipping status', statusCode, '- redirect, no CORS needed:', details.url);
      return;
    }
    
    // Check for Access-Control-Allow-Origin header
    const allowOrigin = responseHeaders.find(h => h.name.toLowerCase() === 'access-control-allow-origin');
    
    console.log('🔍 detectCORS: CORS header check - allowOrigin:', allowOrigin?.value || 'MISSING', 'for type:', reqInfo.type);
    
    if (!allowOrigin) {
      console.log('⚠️ detectCORS: Missing CORS header for:', details.url, 'Type:', reqInfo.type);
      
      // Only report CORS errors for request types that REQUIRE CORS headers
      // fetch, xmlhttprequest always need CORS
      // script/other need CORS if they're dynamic (e.g., .do endpoints, not static .js files)
      const corsRequiredTypes = ['fetch', 'xmlhttprequest', 'xhr'];
      const dynamicScriptTypes = ['script', 'other'];
      
      // Check if it's a dynamic script/resource (API endpoint, not static file)
      // Only include truly dynamic resources that are loaded programmatically
      const isDynamicResource = details.url.includes('.do') || 
                                details.url.includes('/api/') ||
                                details.url.includes('/xmlhttp') ||
                                (details.url.includes('?sysparm_') && !details.url.includes('.jsdbx')) ||
                                (details.url.includes('sn_embeddable_core') && details.url.includes('index.jsdbx'));
      
      const requiresCors = corsRequiredTypes.includes(reqInfo.type) || 
                          (dynamicScriptTypes.includes(reqInfo.type) && isDynamicResource);
      
      if (!requiresCors) {
        console.log('⚠️ detectCORS: Request type', reqInfo.type, 'does not require CORS (static resource), skipping');
        return;
      }
      
      console.log('🎯 detectCORS: Request type', reqInfo.type, 'REQUIRES CORS - reporting error');
      
      const urlWithoutQuery = details.url.split('?')[0];
      const errorKey = `${tabId}:${urlWithoutQuery}:${pageOrigin}`;
      
      if (reportedCorsErrors.has(errorKey)) {
        console.log('⚠️ detectCORS: Already reported this error, skipping:', errorKey);
        return;
      }
      
      console.log('✅ detectCORS: New error, will report:', errorKey);
      
      reportedCorsErrors.add(errorKey);
      setTimeout(() => reportedCorsErrors.delete(errorKey), 30000);
      
      const corsDetails = {
        url: details.url,
        method: reqInfo.method,
        origin: pageOrigin,
        target: requestOrigin,
        missingHeaders: ['Access-Control-Allow-Origin'],
        statusCode: statusCode,
        requestType: reqInfo.type
      };
      
      console.log('🚫 CORS BLOCKED (detectCORS) - Missing Access-Control-Allow-Origin:', corsDetails);
      
      chrome.runtime.sendMessage({ 
        type: 'corsBlocked', 
        details: corsDetails,
        tabId: tabId 
      });
    } else {
      console.log('✅ detectCORS: CORS header present:', allowOrigin.value, 'for URL:', details.url);
    }
  });
}

// Check preflight OPTIONS responses for CORS configuration
function checkPreflightCORS(details) {
  const tabId = details.tabId;
  if (tabId < 0) return;
  
  const reqInfo = requestInfo[details.requestId];
  if (!reqInfo) return;
  
  // Only check OPTIONS requests (preflight)
  if (reqInfo.method !== 'OPTIONS') return;
  
  const pageOrigin = reqInfo.pageOrigin;
  if (!pageOrigin) return;
  
  const requestUrl = new URL(details.url);
  const requestOrigin = requestUrl.origin;
  const requestHost = requestUrl.hostname;
  
  // Only check cross-origin OPTIONS requests
  if (pageOrigin === requestOrigin) return;
  
  // Only check CORS for preflight requests going TO the base URL
  const key = `tab_${tabId}`;
  chrome.storage.local.get([key], (res) => {
    const tabData = res[key];
    const baseUrlHostname = tabData?.baseUrlHostname;
    
    // Base URL must be set to detect CORS
    if (!baseUrlHostname) {
      return;
    }
    
    // Only detect CORS if the request is going TO the base URL
    if (requestHost !== baseUrlHostname) {
      return;
    }
    
    const responseHeaders = details.responseHeaders || [];
    const allowOrigin = responseHeaders.find(h => h.name.toLowerCase() === 'access-control-allow-origin');
    const allowMethods = responseHeaders.find(h => h.name.toLowerCase() === 'access-control-allow-methods');
    const allowHeaders = responseHeaders.find(h => h.name.toLowerCase() === 'access-control-allow-headers');
    
    const missingCorsHeaders = [];
    if (!allowOrigin) {
      missingCorsHeaders.push('Access-Control-Allow-Origin');
    }
    if (!allowMethods) {
      missingCorsHeaders.push('Access-Control-Allow-Methods');
    }
    if (!allowHeaders) {
      missingCorsHeaders.push('Access-Control-Allow-Headers');
    }
    
    // If CORS headers are missing from preflight, report it
    if (missingCorsHeaders.length > 0) {
      // Mark this URL as having preflight failure to avoid duplicate reporting
      const urlWithoutQuery = details.url.split('?')[0];
      const errorKey = `${tabId}:${urlWithoutQuery}:${pageOrigin}`;
      reportedCorsErrors.add(errorKey);
      setTimeout(() => reportedCorsErrors.delete(errorKey), 30000);
      
      const corsDetails = {
        url: details.url,
        method: 'OPTIONS (Preflight)',
        origin: pageOrigin,
        target: requestOrigin,
        missingHeaders: missingCorsHeaders
      };
      
      
      chrome.runtime.sendMessage({ 
        type: 'corsBlocked', 
        details: corsDetails,
        tabId: tabId 
      });
    } else {
    }
  });
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    const tabId = details.tabId;
    if (tabId < 0) return;
    

    
    const responseHeaders = details.responseHeaders || [];
    const loggedH = responseHeaders.find((h) => h.name.toLowerCase() === 'x-is-logged-in');
    if (loggedH) {
      const val = safeParse(loggedH.value);
      saveAndNotify(tabId, { isLoggedIn: val });
    } else {
    }
    
    // CORS checking is handled by checkPreflightCORS and detectCORS functions below
    
    // Check preflight for CORS configuration
    checkPreflightCORS(details);
    // Check regular requests for CORS issues
    detectCORS(details);
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

// Detect actual CORS errors from failed requests
chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    const tabId = details.tabId;
    if (tabId < 0) return;
    
    const reqInfo = requestInfo[details.requestId];
    if (!reqInfo) {
      delete requestInfo[details.requestId];
      return;
    }
    
    // Only report CORS errors for cross-origin requests to base URL
    const pageOrigin = reqInfo.pageOrigin;
    if (!pageOrigin) {
      delete requestInfo[details.requestId];
      return;
    }
    
    const requestUrl = new URL(details.url);
    const requestOrigin = requestUrl.origin;
    const requestHost = requestUrl.hostname;
    
    // Only check cross-origin requests
    if (pageOrigin === requestOrigin) {
      delete requestInfo[details.requestId];
      return;
    }
    
    // Skip WebSocket connections - they don't use CORS
    if (details.url.startsWith('ws://') || details.url.startsWith('wss://')) {
      delete requestInfo[details.requestId];
      return;
    }
    
    // Skip specific URLs that don't need CORS
    const skipUrls = ['/now/nav/ui', '/amb/connect', '/amb/disconnect', '/amb/'];
    if (skipUrls.some(url => details.url.includes(url))) {
      console.log('⚠️ onErrorOccurred: Non-CORS URL, skipping:', details.url);
      delete requestInfo[details.requestId];
      return;
    }
    
    // Log all errors for debugging
    console.log('🔍 onErrorOccurred:', details.error, 'for URL:', details.url);
    
    // Only report actual CORS errors, not canceled/failed requests
    // Most errors are NOT CORS-related, so we filter them out
    const nonCorsErrors = [
      'net::ERR_ABORTED',           // Request canceled
      'net::ERR_BLOCKED_BY_CLIENT', // Blocked by extension/ad blocker
      'net::ERR_FAILED',            // Generic failure (could be many things)
      'net::ERR_CONNECTION_REFUSED', // Server refused connection
      'net::ERR_CONNECTION_RESET',   // Connection reset
      'net::ERR_CONNECTION_CLOSED',  // Connection closed
      'net::ERR_TIMED_OUT',         // Request timed out
      'net::ERR_EMPTY_RESPONSE',    // Empty response
      'net::ERR_INCOMPLETE_CHUNKED_ENCODING', // Incomplete response
      'net::ERR_HTTP2_PROTOCOL_ERROR' // HTTP/2 protocol error
    ];
    
    if (nonCorsErrors.includes(details.error)) {
      console.log('⚠️ Non-CORS error (skipping):', details.error, 'for URL:', details.url);
      delete requestInfo[details.requestId];
      return;
    }
    
    // Check if request is to base URL
    const key = `tab_${tabId}`;
    chrome.storage.local.get([key], (res) => {
      const tabData = res[key];
      const baseUrlHostname = tabData?.baseUrlHostname;
      
      if (!baseUrlHostname || requestHost !== baseUrlHostname) {
        delete requestInfo[details.requestId];
        return;
      }
      
      // This is a failed cross-origin request to base URL - likely CORS error
      console.log('🚫 CORS ERROR (onErrorOccurred):', details.error, 'for URL:', details.url);
      
      const urlWithoutQuery = details.url.split('?')[0];
      const errorKey = `${tabId}:${urlWithoutQuery}:${pageOrigin}`;
      
      if (reportedCorsErrors.has(errorKey)) {
        delete requestInfo[details.requestId];
        return;
      }
      
      reportedCorsErrors.add(errorKey);
      setTimeout(() => reportedCorsErrors.delete(errorKey), 30000);
      
      const corsDetails = {
        url: details.url,
        method: reqInfo.method,
        origin: pageOrigin,
        target: requestOrigin,
        missingHeaders: ['Access-Control-Allow-Origin'],
        error: details.error
      };
      
      chrome.runtime.sendMessage({ 
        type: 'corsBlocked', 
        details: corsDetails,
        tabId: tabId 
      });
    });
    
    // Clean up stored request info
    delete requestInfo[details.requestId];
  },
  { urls: ['<all_urls>'] }
);

// Clean up completed requests
chrome.webRequest.onCompleted.addListener(
  (details) => {
    // Clean up request info after a delay to ensure all listeners have processed
    setTimeout(() => {
      delete requestInfo[details.requestId];
    }, 1000);
  },
  { urls: ['<all_urls>'] }
);

