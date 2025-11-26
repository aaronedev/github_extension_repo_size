const contentDiv = document.getElementById('content');
const settingsToggle = document.getElementById('settings-toggle');
const settingsPanel = document.getElementById('settings-panel');
const patInput = document.getElementById('pat-input');
const saveBtn = document.getElementById('save-token');
const clearBtn = document.getElementById('clear-token');
const settingsMsg = document.getElementById('settings-msg');

// Browser namespace shim
const api = (typeof browser !== 'undefined') ? browser : chrome;

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function displayError(message) {
  contentDiv.innerHTML = `<div class="error">${message}</div>`;
}

function displaySize(repoName, sizeInKb) {
  const bytes = sizeInKb * 1024;
  const sizeKB = (bytes / 1024).toFixed(2) + " KB";
  const sizeMB = (bytes / (1024 * 1024)).toFixed(2) + " MB";
  const sizeGB = (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  const sizeBytes = bytes.toLocaleString() + " Bytes";

  const html = `
    <span id="repo-name">${repoName}</span>
    <div class="result"><span class="label">Raw:</span> <span class="value">${sizeBytes}</span></div>
    <div class="result"><span class="label">KB:</span> <span class="value">${sizeKB}</span></div>
    <div class="result"><span class="label">MB:</span> <span class="value">${sizeMB}</span></div>
    <div class="result"><span class="label">GB:</span> <span class="value">${sizeGB}</span></div>
    <hr style="border: 0; border-top: 1px solid #eee; margin: 10px 0;">
    <div class="result"><span class="label">Best Fit:</span> <span class="value">${formatBytes(bytes)}</span></div>
  `;
  contentDiv.innerHTML = html;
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
    api.storage.sync.get(['github_pat'], (result) => {
      resolve(result.github_pat);
    });
  });
}

function showMsg(msg, isError = false) {
  settingsMsg.textContent = msg;
  settingsMsg.className = isError ? 'error' : 'success-msg';
  setTimeout(() => settingsMsg.textContent = '', 3000);
}

// Settings Event Listeners
settingsToggle.addEventListener('click', (e) => {
  e.preventDefault();
  const isVisible = settingsPanel.style.display === 'block';
  settingsPanel.style.display = isVisible ? 'none' : 'block';
  if (!isVisible) {
    getStoredToken().then(token => {
      if (token) patInput.value = token;
    });
  }
});

saveBtn.addEventListener('click', () => {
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

clearBtn.addEventListener('click', () => {
  api.storage.sync.remove(['github_pat'], () => {
    patInput.value = '';
    showMsg('Token removed');
    init();
  });
});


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

    contentDiv.innerHTML = '<div class="loading">Analyzing...</div>';

    const response = await fetch(apiUrl, { headers });
    
    if (!response.ok) {
      if (response.status === 404) {
        if (!token) {
            throw new Error("Repository not found (or private). <br><br>If private, configure PAT in Settings.");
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

document.addEventListener('DOMContentLoaded', init);