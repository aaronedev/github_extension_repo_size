// Constants
const CONFIG = {
  GITHUB_HOST: 'github.com',
  API_BASE: 'https://api.github.com',
  STORAGE_KEY: 'github_pat',
  DECIMALS: 2
};

// Browser Namespace Shim
const api =
  typeof browser !== 'undefined' ? browser : typeof chrome !== 'undefined' ? chrome : null;

// --- Services ---

const StorageService = {
  get: () =>
    new Promise((resolve) => {
      if (!api || !api.storage) return resolve(null);
      api.storage.sync.get([CONFIG.STORAGE_KEY], (result) => {
        if (api.runtime.lastError) {
          return resolve(null);
        }
        resolve(result ? result[CONFIG.STORAGE_KEY] : null);
      });
    }),

  set: (token) =>
    new Promise((resolve) => {
      if (!api || !api.storage) return resolve();
      api.storage.sync.set({ [CONFIG.STORAGE_KEY]: token }, resolve);
    }),

  remove: () =>
    new Promise((resolve) => {
      if (!api || !api.storage) return resolve();
      api.storage.sync.remove([CONFIG.STORAGE_KEY], resolve);
    })
};

const GitHubService = {
  parseUrl: (urlStr) => {
    try {
      const url = new URL(urlStr);
      if (!url.hostname.includes(CONFIG.GITHUB_HOST)) return null;

      const pathParts = url.pathname.split('/').filter((p) => p.length > 0);
      if (pathParts.length < 2) return null;

      return { owner: pathParts[0], repo: pathParts[1] };
    } catch {
      return null;
    }
  },

  fetchRepoDetails: async (owner, repo, token) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout for multiple reqs

    try {
      const headers = token ? { Authorization: `token ${token}` } : {};
      const signal = controller.signal;

      const [repoRes, commitRes] = await Promise.all([
        fetch(`${CONFIG.API_BASE}/repos/${owner}/${repo}`, { headers, signal }),
        fetch(`${CONFIG.API_BASE}/repos/${owner}/${repo}/commits?per_page=1`, { headers, signal })
      ]);

      if (!repoRes.ok) {
        throw { status: repoRes.status, tokenProvided: !!token };
      }

      const repoData = await repoRes.json();
      let lastCommit = null;

      if (commitRes.ok) {
        const commitData = await commitRes.json();
        if (Array.isArray(commitData) && commitData.length > 0) {
          lastCommit = {
            sha: commitData[0].sha.substring(0, 7),
            date: commitData[0].commit.author.date
          };
        }
      }

      return { 
        name: repoData.full_name, 
        size: repoData.size,
        pushed_at: repoData.pushed_at,
        lastCommit 
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
};

// --- Utilities ---

function formatBytes(bytes, decimals = CONFIG.DECIMALS) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function timeAgo(dateString) {
  const date = new Date(dateString);
  const now = new Date();
  const seconds = Math.floor((now - date) / 1000);

  let interval = Math.floor(seconds / 31536000);
  if (interval > 1) return interval + " years ago";
  if (interval === 1) return interval + " year ago";

  interval = Math.floor(seconds / 2592000);
  if (interval > 1) return interval + " months ago";
  if (interval === 1) return interval + " month ago";

  interval = Math.floor(seconds / 86400);
  if (interval > 1) return interval + " days ago";
  if (interval === 1) return interval + " day ago";

  interval = Math.floor(seconds / 3600);
  if (interval > 1) return interval + " hours ago";
  if (interval === 1) return interval + " hour ago";

  interval = Math.floor(seconds / 60);
  if (interval > 1) return interval + " minutes ago";
  if (interval === 1) return interval + " minute ago";

  return Math.floor(seconds) + " seconds ago";
}

// --- View / UI ---

const UIManager = {
  elements: {},

  init() {
    this.elements = {
      content: document.getElementById('content'),
      settingsToggle: document.getElementById('settings-toggle'),
      settingsPanel: document.getElementById('settings-panel'),
      patInput: document.getElementById('pat-input'),
      saveBtn: document.getElementById('save-token'),
      clearBtn: document.getElementById('clear-token'),
      settingsMsg: document.getElementById('settings-msg')
    };
  },

  renderError(message) {
    if (!this.elements.content) return;
    this.elements.content.innerHTML = '';
    const errorDiv = document.createElement('div');
    errorDiv.className = 'error-card';
    errorDiv.textContent = message;
    this.elements.content.appendChild(errorDiv);
  },

  renderLoading() {
    if (!this.elements.content) return;
    this.elements.content.innerHTML = `
      <div class="loading-container">
        <div class="spinner"></div>
        <div class="loading-text">Analyzing Repository...</div>
      </div>`;
  },

  renderDetails(data) {
    if (!this.elements.content) return;
    const { name, size, lastCommit, pushed_at } = data;
    const bytes = size * 1024;
    const bestFit = formatBytes(bytes);

    this.elements.content.innerHTML = '';

    const card = document.createElement('div');
    card.className = 'repo-card';

    // Header
    const header = document.createElement('div');
    header.className = 'repo-header';
    const title = document.createElement('h2');
    title.textContent = name;
    header.appendChild(title);
    card.appendChild(header);

    // Main Stat (Size)
    const mainStat = document.createElement('div');
    mainStat.className = 'main-stat';
    const sizeVal = document.createElement('div');
    sizeVal.className = 'stat-value';
    sizeVal.textContent = bestFit;

    // Apply color based on size
    const sizeMb = size / 1024;
    const sizeGb = sizeMb / 1024;
    
    if (sizeGb >= 1) {
        sizeVal.style.color = '#cf222e'; // Red
    } else if (sizeMb >= 100) {
        sizeVal.style.color = '#dbab09'; // Orange
    } else {
        sizeVal.style.color = '#2ea44f'; // Green
    }

    const sizeLabel = document.createElement('div');
    sizeLabel.className = 'stat-label';
    sizeLabel.textContent = 'Repository Size';
    mainStat.appendChild(sizeVal);
    mainStat.appendChild(sizeLabel);
    card.appendChild(mainStat);

    // Stats Grid
    const grid = document.createElement('div');
    grid.className = 'stats-grid';

    // Helper for grid items
    const addGridItem = (label, value, isCode = false) => {
      const item = document.createElement('div');
      item.className = 'grid-item';
      const lbl = document.createElement('div');
      lbl.className = 'grid-label';
      lbl.textContent = label;
      const val = document.createElement('div');
      val.className = isCode ? 'grid-value code-font' : 'grid-value';
      val.textContent = value;
      item.appendChild(lbl);
      item.appendChild(val);
      grid.appendChild(item);
    };

    addGridItem('Raw Size', bytes.toLocaleString() + ' Bytes');
    
    if (lastCommit) {
        addGridItem('Latest Commit', lastCommit.sha, true);
        addGridItem('Last Updated', timeAgo(lastCommit.date));
    } else {
        // Fallback if commits endpoint failed or empty
        addGridItem('Last Pushed', timeAgo(pushed_at));
    }

    card.appendChild(grid);
    this.elements.content.appendChild(card);
  },

  updateBadge(sizeInKb, tabId) {
    const action = api.action || api.browserAction;
    if (!action) return;

    let text = '';
    const mb = sizeInKb / 1024;
    const gb = mb / 1024;

    if (gb >= 1) {
      if (gb >= 10) {
        text = gb.toFixed(0) + 'G';
      } else {
        text = gb.toFixed(1) + 'G';
      }
    } else if (mb >= 1) {
      text = Math.round(mb) + 'M';
    } else {
      text = Math.round(sizeInKb) + 'K';
    }

    if (text.length > 5) {
      console.warn(`Badge text "${text}" is long and may be truncated.`);
    }

    action.setBadgeText({ text, tabId });

    // Color logic: <100MB Green, 100MB-1GB Orange, >1GB Red
    let color = '#2ea44f'; // Green
    if (gb >= 1) {
        color = '#cf222e'; // Red
    } else if (mb >= 100) {
        color = '#dbab09'; // Orange
    }

    action.setBadgeBackgroundColor({ color, tabId });
  },

  showSettingsMsg(msg, isError = false) {
    const el = this.elements.settingsMsg;
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? 'error' : 'success-msg';
    setTimeout(() => (el.textContent = ''), 3000);
  },

  toggleSettings(forceShow = false) {
    if (!this.elements.settingsPanel) return;
    const isVisible = this.elements.settingsPanel.style.display === 'block';
    this.elements.settingsPanel.style.display = forceShow || !isVisible ? 'block' : 'none';
  }
};

// --- Controller ---

async function getActiveTab() {
  return new Promise((resolve, reject) => {
    const queryOptions = { active: true, currentWindow: true };
    try {
      if (typeof browser !== 'undefined') {
        browser.tabs
          .query(queryOptions)
          .then((tabs) => resolve(tabs[0]))
          .catch(reject);
      } else {
        chrome.tabs.query(queryOptions, (tabs) => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(tabs[0]);
        });
      }
    } catch (e) {
      reject(e);
    }
  });
}

async function handleApiError(error) {
  if (error.status === 404) {
    const msg = error.tokenProvided
      ? 'Repository not found. Check permissions.'
      : 'Repository not found (or private).\n\nIf private, configure PAT in Settings.';
    UIManager.renderError(msg);
  } else if (error.status === 403) {
    UIManager.renderError('API Rate Limit exceeded or Forbidden.');
  } else if (error.status === 401) {
    UIManager.renderError('Invalid Token. Please check Settings.');
  } else {
    UIManager.renderError(`GitHub API Error: ${error.status || 'Unknown'}`);
  }
}

async function init() {
  try {
    const tab = await getActiveTab();
    if (!tab || !tab.url) return UIManager.renderError('No active tab found.');

    const repoDetails = GitHubService.parseUrl(tab.url);
    if (!repoDetails) return UIManager.renderError('Not a GitHub repository.');

    const token = await StorageService.get();

    UIManager.renderLoading();

    try {
      const data = await GitHubService.fetchRepoDetails(repoDetails.owner, repoDetails.repo, token);
      UIManager.renderDetails(data);
      if (tab && tab.id) {
        UIManager.updateBadge(data.size, tab.id);
      }
    } catch (apiError) {
      if (apiError.name === 'AbortError') {
        UIManager.renderError('Request timed out. Please try again.');
      } else if (apiError.status) {
        await handleApiError(apiError);
      } else {
        throw apiError;
      }
    }
  } catch (error) {
    UIManager.renderError(error.message || 'An unexpected error occurred.');
  }
}

function bindEvents() {
  const { settingsToggle, saveBtn, clearBtn, patInput } = UIManager.elements;

  if (settingsToggle) {
    settingsToggle.addEventListener('click', (e) => {
      e.preventDefault();
      UIManager.toggleSettings();
      if (UIManager.elements.settingsPanel.style.display === 'block') {
        StorageService.get().then((token) => {
          if (token && patInput) patInput.value = token;
        });
      }
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      if (!patInput) return;
      const token = patInput.value.trim();
      if (!token) return UIManager.showSettingsMsg('Token cannot be empty', true);

      await StorageService.set(token);
      UIManager.showSettingsMsg('Token saved!');
      init(); // Reload
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      await StorageService.remove();
      if (patInput) patInput.value = '';
      UIManager.showSettingsMsg('Token removed');
      init(); // Reload
    });
  }
}

function setupDOM() {
  UIManager.init();
  bindEvents();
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
    displayError: UIManager.renderError.bind(UIManager), // Alias
    displaySize: UIManager.renderDetails.bind(UIManager), // Update Alias
    init,
    setupDOM,
    UIManager,
    GitHubService,
    StorageService
  };
}
