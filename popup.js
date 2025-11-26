let contentDiv, settingsToggle, settingsPanel, patInput, saveBtn, clearBtn, settingsMsg;

// Browser namespace shim
const api = (typeof browser !== 'undefined') ? browser : (typeof chrome !== 'undefined' ? chrome : null);

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function displayError(message) {
  if (!contentDiv) return;
  contentDiv.innerHTML = '';
  const errorDiv = document.createElement('div');
  errorDiv.className = 'error';
  errorDiv.style.whiteSpace = 'pre-wrap'; // Handle newlines
  errorDiv.textContent = message;
  contentDiv.appendChild(errorDiv);
}

function displaySize(repoName, sizeInKb) {
  if (!contentDiv) return;
  const bytes = sizeInKb * 1024;
  const sizeKB = (bytes / 1024).toFixed(2) + " KB";
  const sizeMB = (bytes / (1024 * 1024)).toFixed(2) + " MB";
  const sizeGB = (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  const sizeBytes = bytes.toLocaleString() + " Bytes";

  contentDiv.innerHTML = '';

  const nameSpan = document.createElement('span');
  nameSpan.id = 'repo-name';
  nameSpan.textContent = repoName;
  contentDiv.appendChild(nameSpan);

  const createRow = (label, value) => {
    const div = document.createElement('div');
    div.className = 'result';
    
    const labelSpan = document.createElement('span');
    labelSpan.className = 'label';
    labelSpan.textContent = label + ' ';
    
    const valueSpan = document.createElement('span');
    valueSpan.className = 'value';
    valueSpan.textContent = value;
    
    div.appendChild(labelSpan);
    div.appendChild(valueSpan);
    return div;
  };

  contentDiv.appendChild(createRow('Raw:', sizeBytes));
  contentDiv.appendChild(createRow('KB:', sizeKB));
  contentDiv.appendChild(createRow('MB:', sizeMB));
  contentDiv.appendChild(createRow('GB:', sizeGB));

  const hr = document.createElement('hr');
  hr.style.border = '0';
  hr.style.borderTop = '1px solid #eee';
  hr.style.margin = '10px 0';
  contentDiv.appendChild(hr);

  contentDiv.appendChild(createRow('Best Fit:', formatBytes(bytes)));
}

function getActiveTab() {
  return new Promise((resolve, reject) => {
    if (typeof browser !== 'undefined') {
      browser.tabs.query({active: true, currentWindow: true})
        .then(tabs => resolve(tabs[0]))
        .catch(reject);
    } else {
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          resolve(tabs[0]);
        }
      });
    }
  });
}

function getStoredToken() {
  return new Promise((resolve) => {
    if (!api || !api.storage) {
        resolve(null);
        return;
    }
    api.storage.sync.get(['github_pat'], (result) => {
      resolve(result.github_pat);
    });
  });
}

function showMsg(msg, isError = false) {
  if (!settingsMsg) return;
  settingsMsg.textContent = msg;
  settingsMsg.className = isError ? 'error' : 'success-msg';
  setTimeout(() => settingsMsg.textContent = '', 3000);
}

function setupDOM() {
  contentDiv = document.getElementById('content');
  settingsToggle = document.getElementById('settings-toggle');
  settingsPanel = document.getElementById('settings-panel');
  patInput = document.getElementById('pat-input');
  saveBtn = document.getElementById('save-token');
  clearBtn = document.getElementById('clear-token');
  settingsMsg = document.getElementById('settings-msg');

  // Settings Event Listeners
  if (settingsToggle) {
    settingsToggle.addEventListener('click', (e) => {
      e.preventDefault();
      const isVisible = settingsPanel.style.display === 'block';
      settingsPanel.style.display = isVisible ? 'none' : 'block';
      if (!isVisible) {
        getStoredToken().then(token => {
          if (token && patInput) patInput.value = token;
        });
      }
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      if (!patInput) return;
      const token = patInput.value.trim();
      if (!token) {
        showMsg('Token cannot be empty', true);
        return;
      }
      api.storage.sync.set({ github_pat: token }, () => {
        showMsg('Token saved!');
        // Reload data if we are on a repo page
        init(); 
      });
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      api.storage.sync.remove(['github_pat'], () => {
        if (patInput) patInput.value = '';
        showMsg('Token removed');
        init();
      });
    });
  }
}

async function init() {
  try {
    const tab = await getActiveTab();
    if (!tab || !tab.url) {
      displayError("No active tab found.");
      return;
    }

    const url = new URL(tab.url);
    if (!url.hostname.includes('github.com')) {
      displayError("Not a GitHub repository.");
      return;
    }

    const pathParts = url.pathname.split('/').filter(p => p.length > 0);
    if (pathParts.length < 2) {
      displayError("Cannot determine repository from URL.");
      return;
    }

    const owner = pathParts[0];
    const repo = pathParts[1];
    
    // Check if there is a token
    const token = await getStoredToken();
    const headers = {};
    if (token) {
      headers['Authorization'] = `token ${token}`;
    }

    const apiUrl = `https://api.github.com/repos/${owner}/${repo}`;

    if (contentDiv) contentDiv.innerHTML = '<div class="loading">Analyzing...</div>';

    const response = await fetch(apiUrl, { headers });
    
    if (!response.ok) {
      if (response.status === 404) {
        if (!token) {
            throw new Error("Repository not found (or private).\n\nIf private, configure PAT in Settings.");
        } else {
            throw new Error("Repository not found. Check permissions.");
        }
      } else if (response.status === 403) {
        throw new Error("API Rate Limit exceeded or Forbidden.");
      } else if (response.status === 401) {
        throw new Error("Invalid Token. Please check Settings.");
      } else {
        throw new Error(`GitHub API Error: ${response.status}`);
      }
    }

    const data = await response.json();
    displaySize(data.full_name, data.size);

  } catch (error) {
    displayError(error.message);
  }
}

// Initialize on load
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        setupDOM();
        init();
    });
}

// Export for testing
if (typeof module !== 'undefined') {
  module.exports = {
    formatBytes,
    displayError,
    displaySize,
    init,
    setupDOM,
  };
}