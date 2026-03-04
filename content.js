// Content script to extract ServiceNow base URL from nowUiFramework
console.log('📄 Content script loaded on:', window.location.href);

// Inject script into page context to access nowUiFramework
const script = document.createElement('script');
script.textContent = `
  (function() {
    console.log('🔍 Injected script running, checking for nowUiFramework...');
    
    function extractAndSendBaseUrl() {
      try {
        if (typeof nowUiFramework !== 'undefined') {
          console.log('✅ nowUiFramework found!');
        }
        
        if (typeof nowUiFramework !== 'undefined' && nowUiFramework.getEmbeddableBaseUrl) {
          const baseUrl = nowUiFramework.getEmbeddableBaseUrl();
          console.log('🏛️ Base URL extracted:', baseUrl);
          
          // Send to content script via custom event
          window.dispatchEvent(new CustomEvent('serviceNowBaseUrl', {
            detail: { baseUrl: baseUrl }
          }));
          
          return true;
        }
        return false;
      } catch (e) {
        return false;
      }
    }
    
    // Try immediately
    let extracted = extractAndSendBaseUrl();
    
    // If not available, retry periodically
    if (!extracted) {
      let attempts = 0;
      const maxAttempts = 20;
      
      const intervalId = setInterval(() => {
        attempts++;
        extracted = extractAndSendBaseUrl();
        
        if (extracted || attempts >= maxAttempts) {
          clearInterval(intervalId);
          if (!extracted) {
          }
        }
      }, 500);
    }
  })();
`;
(document.head || document.documentElement).appendChild(script);
script.remove();

// Listen for base URL from injected script
window.addEventListener('serviceNowBaseUrl', (event) => {
  const baseUrl = event.detail.baseUrl;
  console.log('📤 Content script received base URL, sending to background:', baseUrl);
  
  // Send to background script
  chrome.runtime.sendMessage({
    type: 'baseUrlExtracted',
    baseUrl: baseUrl
  }, (response) => {
    if (chrome.runtime.lastError) {
      console.error('❌ Error sending to background:', chrome.runtime.lastError);
    } else {
      console.log('✅ Successfully sent to background');
    }
  });
});
