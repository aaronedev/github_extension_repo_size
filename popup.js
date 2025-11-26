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
      api.storage.sync.get([CONFIG.STORAGE_KEY], (result) => resolve(result[CONFIG.STORAGE_KEY]));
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

  fetchRepoSize: async (owner, repo, token) => {
    const headers = token ? { Authorization: `token ${token}` } : {};
    const response = await fetch(`${CONFIG.API_BASE}/repos/${owner}/${repo}`, { headers });

    if (!response.ok) {
      throw { status: response.status, tokenProvided: !!token };
    }

    const data = await response.json();
    return { name: data.full_name, size: data.size };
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
    errorDiv.className = 'error';
    errorDiv.textContent = message;
    this.elements.content.appendChild(errorDiv);
  },

  renderLoading() {
    if (!this.elements.content) return;
    this.elements.content.innerHTML = '<div class="loading">Analyzing...</div>';
  },

  renderSize(repoName, sizeInKb) {
    if (!this.elements.content) return;
    const bytes = sizeInKb * 1024;

    this.elements.content.innerHTML = '';

    const createEl = (tag, text, className, id) => {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      if (className) el.className = className;
      if (id) el.id = id;
      return el;
    };

    const createRow = (label, value) => {
      const div = createEl('div', '', 'result');
      div.appendChild(createEl('span', label + ' ', 'label'));
      div.appendChild(createEl('span', value, 'value'));
      return div;
    };

    this.elements.content.appendChild(createEl('span', repoName, '', 'repo-name'));

    // Formatting logic
    this.elements.content.appendChild(createRow('Raw:', bytes.toLocaleString() + ' Bytes'));
    this.elements.content.appendChild(createRow('KB:', (bytes / 1024).toFixed(2) + ' KB'));
    this.elements.content.appendChild(createRow('MB:', (bytes / (1024 * 1024)).toFixed(2) + ' MB'));
    this.elements.content.appendChild(
      createRow('GB:', (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB')
    );

    const hr = document.createElement('hr');
    Object.assign(hr.style, { border: '0', borderTop: '1px solid #eee', margin: '10px 0' });
    this.elements.content.appendChild(hr);

    this.elements.content.appendChild(createRow('Best Fit:', formatBytes(bytes)));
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
      const data = await GitHubService.fetchRepoSize(repoDetails.owner, repoDetails.repo, token);
      UIManager.renderSize(data.name, data.size);
    } catch (apiError) {
      if (apiError.status) {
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
    displayError: UIManager.renderError.bind(UIManager), // Alias for backward compat in tests
    displaySize: UIManager.renderSize.bind(UIManager), // Alias for backward compat in tests
    init,
    setupDOM,
    // Expose internals if needed for advanced testing
    UIManager,
    GitHubService,
    StorageService
  };
}
