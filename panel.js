const output = document.getElementById('output');
const errorContainer = document.getElementById('error');
const corsContainer = document.getElementById('cors-warnings');
const authStatusContainer = document.getElementById('auth-status');
const tabId = chrome.devtools.inspectedWindow.tabId;

// Track if URL mismatch is currently shown
let urlMismatchShown = false;
let urlMismatchDetails = null;

// Collect all finished requests for later lookup (for ZIP download)
const finishedRequests = [];
chrome.devtools.network.onRequestFinished.addListener(request => {
  finishedRequests.push(request);
});

// Track when console capture started
const startTime = new Date();

// Try to extract base URL from nowUiFramework when panel loads
chrome.devtools.inspectedWindow.eval(
  `(function() {
    if (typeof nowUiFramework !== 'undefined' && nowUiFramework.getEmbeddableBaseUrl) {
      return nowUiFramework.getEmbeddableBaseUrl();
    }
    return null;
  })()`,
  (result, error) => {
    if (!error && result) {
      console.log('📍 Panel extracted base URL from nowUiFramework:', result);
      // Send to background script
      chrome.runtime.sendMessage({
        type: 'baseUrlExtracted',
        baseUrl: result,
        tabId: tabId
      }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('Error sending base URL to background:', chrome.runtime.lastError);
        } else {
          console.log('✅ Base URL sent to background successfully');
        }
      });
    } else if (error) {
      console.log('⚠️ Could not extract base URL from nowUiFramework:', error);
    } else {
      console.log('⚠️ nowUiFramework not found on this page');
    }
  }
);

// Function to initialize console capture in the inspected page
function initializeConsoleCapture() {
  chrome.devtools.inspectedWindow.eval(
    `(function() {
      if (window.__consoleCaptureInitialized) {
        // Don't return early - reinitialize to ensure it works after page reload
      }
      
      const originalLog = console.log;
      const originalError = console.error;
      const originalWarn = console.warn;
      const originalInfo = console.info;
      const originalDebug = console.debug;
      const originalTrace = console.trace;
      
      window.__capturedLogs = [];
      window.__consoleCaptureInitialized = true;
      
      // Helper to serialize arguments
      function serializeArgs(args) {
        return Array.from(args).map(arg => {
          if (arg === null) return 'null';
          if (arg === undefined) return 'undefined';
          if (typeof arg === 'string') return arg;
          if (typeof arg === 'number' || typeof arg === 'boolean') return String(arg);
          if (typeof arg === 'function') return '[Function]';
          if (arg instanceof Error) return arg.stack || arg.message;
          try {
            return JSON.stringify(arg);
          } catch (e) {
            return String(arg);
          }
        });
      }
      
      console.log = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'log',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalLog.apply(console, args);
      };
      
      console.error = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'error',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalError.apply(console, args);
      };
      
      console.warn = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'warn',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalWarn.apply(console, args);
      };
      
      console.info = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'info',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalInfo.apply(console, args);
      };
      
      console.debug = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'debug',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalDebug.apply(console, args);
      };
      
      console.trace = function(...args) {
        try {
          window.__capturedLogs.push({
            level: 'trace',
            args: serializeArgs(args),
            timestamp: Date.now()
          });
        } catch (e) {}
        originalTrace.apply(console, args);
      };
      
      // Capture existing errors
      window.addEventListener('error', function(e) {
        try {
          window.__capturedLogs.push({
            level: 'error',
            args: ['Uncaught Error:', e.message, 'at', e.filename + ':' + e.lineno + ':' + e.colno],
            timestamp: Date.now()
          });
        } catch (err) {}
      });
      
      return 'Console capture initialized successfully';
    })()`,
    (result, isException) => {
      if (!isException) {
        
        // Verify the capture is working by checking the array after a short delay
        setTimeout(() => {
          chrome.devtools.inspectedWindow.eval(
            'window.__capturedLogs ? window.__capturedLogs.length : "not found"',
            (count, err) => {
              if (!err) {
                if (count === 0 || count === 'not found') {
                }
              }
            }
          );
        }, 2000);
      } else {
      }
    }
  );
}

// Initialize console capture on panel load
initializeConsoleCapture();

// Re-initialize console capture when the page navigates/reloads
chrome.devtools.network.onNavigated.addListener(() => {
  // Small delay to ensure page is ready
  setTimeout(() => {
    initializeConsoleCapture();
  }, 100);
});

// Function to format log entry
function formatLogEntry(level, args, timestamp) {
  const time = new Date(timestamp);
  const timeStr = time.toLocaleTimeString() + '.' + time.getMilliseconds();
  const argsStr = Array.from(args).map(arg => {
    if (typeof arg === 'object') {
      try {
        return JSON.stringify(arg, null, 2);
      } catch (e) {
        return String(arg);
      }
    }
    return String(arg);
  }).join(' ');
  return `[${timeStr}] [${level.toUpperCase()}] ${argsStr}`;
}

// Capture console logs from the inspected page
chrome.devtools.inspectedWindow.eval(
  `(function() {
    if (window.__consoleCaptureInitialized) {
      return 'Console capture already initialized';
    }
    
    const originalLog = console.log;
    const originalError = console.error;
    const originalWarn = console.warn;
    const originalInfo = console.info;
    const originalDebug = console.debug;
    const originalTrace = console.trace;
    
    window.__capturedLogs = [];
    window.__consoleCaptureInitialized = true;
    
    // Helper to serialize arguments
    function serializeArgs(args) {
      return Array.from(args).map(arg => {
        if (arg === null) return 'null';
        if (arg === undefined) return 'undefined';
        if (typeof arg === 'string') return arg;
        if (typeof arg === 'number' || typeof arg === 'boolean') return String(arg);
        if (typeof arg === 'function') return '[Function]';
        if (arg instanceof Error) return arg.stack || arg.message;
        try {
          return JSON.stringify(arg);
        } catch (e) {
          return String(arg);
        }
      });
    }
    
    console.log = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'log',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalLog.apply(console, args);
    };
    
    console.error = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'error',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalError.apply(console, args);
    };
    
    console.warn = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'warn',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalWarn.apply(console, args);
    };
    
    console.info = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'info',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalInfo.apply(console, args);
    };
    
    console.debug = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'debug',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalDebug.apply(console, args);
    };
    
    console.trace = function(...args) {
      try {
        window.__capturedLogs.push({
          level: 'trace',
          args: serializeArgs(args),
          timestamp: Date.now()
        });
      } catch (e) {}
      originalTrace.apply(console, args);
    };
    
    // Capture existing errors
    window.addEventListener('error', function(e) {
      try {
        window.__capturedLogs.push({
          level: 'error',
          args: ['Uncaught Error:', e.message, 'at', e.filename + ':' + e.lineno + ':' + e.colno],
          timestamp: Date.now()
        });
      } catch (err) {}
    });
    
    return 'Console capture initialized successfully';
  })()`,
  (result, isException) => {
    if (!isException) {
      
      // Verify the capture is working by checking the array after a short delay
      setTimeout(() => {
        chrome.devtools.inspectedWindow.eval(
          'window.__capturedLogs ? window.__capturedLogs.length : "not found"',
          (count, err) => {
            if (!err) {
              if (count === 0 || count === 'not found') {
              }
            }
          }
        );
      }, 2000);
    } else {
    }
  }
);

function show(obj) {
  // Debug: Log all properties of the object
  
  // Check if origin/host are in nested objects and flatten them
  let origin = obj.origin;
  let host = obj.host;
  
  
  // Check common nested locations
  if (!origin || !host) {
    // Check if data is nested in embeddable_macroponent or other properties
    for (const key in obj) {
      if (obj[key] && typeof obj[key] === 'object') {
        if (!origin && obj[key].origin) {
          origin = obj[key].origin;
        }
        if (!host && obj[key].host) {
          host = obj[key].host;
        }
      }
    }
  }
  
  
  // Update obj with flattened values for later use
  if (origin) obj.origin = origin;
  if (host) obj.host = host;
  

  // --- Download ZIP button logic: TOP LEVEL ONLY ---
// --- Download ZIP button logic: Attach directly at top-level ---
const btn = document.getElementById('download-logs');
if (btn) {
  // Remove all previous click handlers by replacing with a clone
  const newBtn = btn.cloneNode(true);
  btn.parentNode.replaceChild(newBtn, btn);

  newBtn.addEventListener('click', async () => {
    newBtn.disabled = true;
    try {
      if (typeof JSZip === 'undefined') {
        alert('JSZip library is missing.');
        newBtn.disabled = false;
        return;
      }
      chrome.devtools.network.getHAR(async function(harLog) {
        if (!harLog || !harLog.entries || harLog.entries.length === 0) {
          alert('No network activity to export. Open the Network tab and reload the page.');
          newBtn.disabled = false;
          return;
        }
        try {
          const harString = JSON.stringify(harLog, null, 2);
          const zip = new JSZip();
          zip.file('logs.har', harString);

          // --- Capture and add browser console logs ---
          
          // First check if the capture array exists
          chrome.devtools.inspectedWindow.eval(
            'typeof window.__capturedLogs',
            (type, err) => {
            }
          );
          
          chrome.devtools.inspectedWindow.eval(
            'JSON.stringify(window.__capturedLogs || [])',
            (resultStr, isException) => {
              
              let result = [];
              try {
                result = JSON.parse(resultStr || '[]');
              } catch (e) {
              }
              
              if (result && result.length > 0) {
                
                // Format logs
                let logsText = '=== Browser Console Logs ===\n';
                logsText += `Captured from: ${startTime.toLocaleString()}\n`;
                logsText += `Total entries: ${result.length}\n\n`;
                logsText += '================================\n\n';
                
                result.forEach(logEntry => {
                  const formatted = formatLogEntry(logEntry.level, logEntry.args, logEntry.timestamp);
                  logsText += formatted + '\n';
                });
                
                zip.file('browser_logs.txt', logsText);
              } else {
                const noLogsMessage = `=== Browser Console Logs ===

No logs captured.

To capture console logs:
1. Keep DevTools open on this panel
2. Reload the page (Cmd+R or F5)
3. Interact with the page to generate console activity
4. Then click Download

Note: Only logs generated AFTER opening DevTools are captured.
Logs that appeared before opening DevTools cannot be captured retroactively.

Capture started at: ${startTime.toLocaleString()}
`;
                zip.file('browser_logs.txt', noLogsMessage);
              }
            }
          );

          // --- Find all .html requests in HAR and log them ---
          const allHtmlHarEntries = harLog.entries.filter(e => (e.response && e.response.content && e.response.content.mimeType && e.response.content.mimeType.includes('html')) || (e.request.url && e.request.url.match(/\.html(\?|$)/)));

          // --- Find all .html requests in finishedRequests and log them ---
          const allHtmlFinished = finishedRequests.filter(r => r.request && r.request.url && r.request.url.match(/\.html(\?|$)/));

          // --- Try to find the first .html HAR entry ---
          let htmlEntry = allHtmlHarEntries[0];
          if (htmlEntry) {
            
            // Extract HTML content from HAR entry
            if (htmlEntry.response && htmlEntry.response.content && htmlEntry.response.content.text) {
              let htmlContent = htmlEntry.response.content.text;
              
              // Decode if base64 encoded
              if (htmlEntry.response.content.encoding === 'base64') {
                try {
                  htmlContent = atob(htmlContent);
                } catch (e) {
                }
              }
              
              if (htmlContent) {
                // Save the full HTML as a text file
                zip.file('embed_code_full.txt', htmlContent);
              }
            } else {
              
              // Fallback: Try to get content from Sources using getResources()
              chrome.devtools.inspectedWindow.getResources((resources) => {
                const htmlResource = resources.find(r => r.url === htmlEntry.request.url);
                
                if (htmlResource) {
                  htmlResource.getContent((content, encoding) => {
                    if (content) {
                      // Save the full HTML as a text file
                      zip.file('embed_code_full.txt', content);
                    } else {
                    }
                    
                    // Generate and download the ZIP
                    zip.generateAsync({type:"blob"}).then(contentBlob => {
                      const url = URL.createObjectURL(contentBlob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = "logs.zip";
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                      newBtn.disabled = false;
                    });
                  });
                } else {
                  
                  // Generate ZIP without embed code
                  zip.generateAsync({type:"blob"}).then(contentBlob => {
                    const url = URL.createObjectURL(contentBlob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = "logs.zip";
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    newBtn.disabled = false;
                  });
                }
              });
              return; // Exit early since we're handling ZIP generation in the callback
            }
            
            // Generate and download the ZIP
            const content = await zip.generateAsync({type:"blob"});
            const url = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = url;
            a.download = "logs.zip";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            newBtn.disabled = false;
          } else {
            // No HTML entry found, just zip HAR
            const content = await zip.generateAsync({type:"blob"});
            const url = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = url;
            a.download = "logs.zip";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            newBtn.disabled = false;
          }
        } catch (e) {
          alert('Error creating or downloading ZIP: ' + e.message);
          newBtn.disabled = false;
        }
      });
    } catch (e) {
      newBtn.disabled = false;
    }
  });
} else {
}


  function getEmbedCodeFromNetwork(callback) {
  chrome.devtools.network.getHAR(function(harLog) {
    if (!harLog || !harLog.entries) {
      callback('');
      return;
    }
    // Search all entries for an HTML response containing <script type="module">
    for (let i = harLog.entries.length - 1; i >= 0; i--) {
      const entry = harLog.entries[i];
      if (
        entry.response &&
        entry.response.content &&
        entry.response.content.text &&
        entry.response.content.mimeType &&
        entry.response.content.mimeType.includes('html')
      ) {
        let body = entry.response.content.text;
        if (entry.response.content.encoding === 'base64') {
          body = atob(body);
        }
        const match = body.match(/<script[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/);
        if (match) {
          callback(match[0]);
          return;
        }
      }
    }
    callback('');
  });
}

  let loginMessage;
  if (obj.isLoggedIn === true) {
    loginMessage = " ✅ User is logged in.";
  } else if (obj.isLoggedIn === false) {
    loginMessage = " ⚠️ User is not logged in.";
  } else {
    loginMessage = "ℹ️ Login status: Unknown (x-is-logged-in header not found)";
  }
  
  // Display the login message
  output.textContent = loginMessage;

  // Check if host and origin are the same
  
  if (obj.origin && obj.host) {
    try {
      const originHost = new URL(obj.origin).hostname;
      const requestHost = obj.host;
      const isAuthenticated = originHost === requestHost;
      showAuthStatus(isAuthenticated);
    } catch (e) {
      if (authStatusContainer) {
        authStatusContainer.innerHTML = `ℹ️ Auth check failed: ${e.message}`;
        authStatusContainer.style.display = 'block';
      }
    }
  } else {
    // If URL mismatch was shown, keep showing it
    if (urlMismatchShown && urlMismatchDetails) {
      showUrlMismatch(urlMismatchDetails);
    } else if (authStatusContainer && authStatusContainer.innerHTML.trim() === '') {
      authStatusContainer.style.display = 'none';
    }
  }

  clearError();
}

function showError(errorType, details) {
  const errorMessages = {
    'NOT_LOGGED_IN': {
      title: ' User Not Logged In',
      message: 'Please log in to your account to view authentication headers.',
      action: 'Log in on the website and refresh the page.'
    },
    'NO_DATA': {
      title: '📭 No Data Available',
      message: 'No header data has been captured yet.',
      action: 'Make a request on the webpage to capture headers.'
    },
    'INVALID_DATA': {
      title: '❌ Invalid Data',
      message: details || 'The data received was invalid or malformed.',
      action: 'Refresh the page and try again.'
    }
  };

  const error = errorMessages[errorType] || errorMessages['INVALID_DATA'];
  output.textContent = '{}';
  if (errorContainer) {
    errorContainer.style.display = 'block';
    errorContainer.innerHTML = `<div class="error-box"><strong>${error.title}</strong><br>${error.message}<br><small>${error.action}</small></div>`;
  }
}

function clearError() {
  if (errorContainer) {
    errorContainer.style.display = 'none';
  }
}

// ask background for current stored value
chrome.runtime.sendMessage({ type: 'getCurrent', tabId }, (res) => {
  if (res && res.data) {
    // Validate the data - only show error if explicitly false
    if (res.data.isLoggedIn === false) {
      showError('NOT_LOGGED_IN');
      return;
    }
    show(res.data);
  } else {
    showError('NO_DATA');
  }
});


// Function to show authentication status
function showAuthStatus(authenticated) {
  if (authStatusContainer) {
    if (!authenticated) {
      authStatusContainer.innerHTML = ' Custom URL is not implemented';
      authStatusContainer.style.display = 'block';
    } else {
      authStatusContainer.innerHTML = '✅ Custom URL is implemented';
      authStatusContainer.style.display = 'block';
    }
  }
}

// Function to show URL mismatch (base URL vs custom URL)
function showUrlMismatch(details) {
  urlMismatchShown = true;
  urlMismatchDetails = details;
  if (authStatusContainer) {
    authStatusContainer.innerHTML = '⚠️ Custom URL is not implemented';
    authStatusContainer.style.display = 'block';
  }
}

// Function to show detailed CORS blocked information
function showCorsBlocked(details) {
  
  // Get current stored data to compare host with origin
  chrome.runtime.sendMessage({ type: 'getCurrent', tabId }, (res) => {
    if (res && res.data && res.data.host && res.data.origin) {
      try {
        const originHost = new URL(res.data.origin).hostname;
        const requestHost = res.data.host;
        
        
        if (requestHost !== originHost) {
          if (authStatusContainer) {
            authStatusContainer.innerHTML = '⚠️ Custom URL is not implemented';
            authStatusContainer.style.display = 'block';
          }
        } else {
          if (authStatusContainer) {
            authStatusContainer.innerHTML = '✅ Custom URL is implemented';
            authStatusContainer.style.display = 'block';
          }
        }
      } catch (e) {
      }
    }
  });
  
  if (corsContainer) {
    const warningDiv = document.createElement('div');
    warningDiv.className = 'cors-warning';
    warningDiv.innerHTML = `
      <strong>🚫 CORS Configuration Required</strong><br><br>
      <strong>URL:</strong> ${details.url}<br>
      Please configure the necessary CORS headers to allow cross-origin requests.<br>
      <a href="https://www.servicenow.com/docs/r/customer-service-management/create-cors-for-rest-api-ec.html" target="_blank" style="color: #4A90E2; text-decoration: underline;">Configure</a><br>
      <small>Detected at: ${new Date().toLocaleTimeString()}</small>
    `;
    corsContainer.appendChild(warningDiv);
    corsContainer.style.display = 'block';
  } else {
  }
}

// listen for live updates
chrome.runtime.onMessage.addListener((msg) => {
  
  if (msg && msg.type === 'headerUpdate' && msg.tabId === tabId) {
    // Always show the data to perform authentication checks
    show(msg.data);
    
    // Show login error if explicitly false, but don't prevent showing other data
    if (msg.data && msg.data.isLoggedIn === false) {
      showError('NOT_LOGGED_IN');
    }
  }
  
  // Listen for detailed CORS blocked messages
  if (msg && msg.type === 'corsBlocked') {
    if (!msg.tabId || msg.tabId === tabId) {
      showCorsBlocked(msg.details);
    }
  }
  
  // Listen for URL mismatch messages (base URL vs custom URL)
  if (msg && msg.type === 'urlMismatch') {
    // Show for this tab or if no specific tab is mentioned
    if (!msg.tabId || msg.tabId === tabId) {
      showUrlMismatch(msg.details);
    } else {
    }
  }
  
  // Listen for custom URL status messages
  if (msg && msg.type === 'customUrlStatus') {
    if (!msg.tabId || msg.tabId === tabId) {
      if (authStatusContainer) {
        // Remove existing classes
        authStatusContainer.className = '';
        
        if (msg.implemented) {
          authStatusContainer.innerHTML = '✅ Custom URL is implemented';
          authStatusContainer.className = 'success';
        } else {
          authStatusContainer.innerHTML = '⚠️ Custom URL is NOT implemented';
          authStatusContainer.className = 'warning';
        }
        authStatusContainer.style.display = 'flex';
      }
    }
  }
});