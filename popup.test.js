/**
 * @jest-environment jsdom
 */

// Mock chrome API
global.chrome = {
  tabs: {
    query: jest.fn()
  },
  runtime: {
    lastError: null
  },
  storage: {
    sync: {
      get: jest.fn(),
      set: jest.fn(),
      remove: jest.fn()
    }
  }
};

// Mock fetch
global.fetch = jest.fn();

const { formatBytes, displayError, displaySize, init, setupDOM } = require('./popup.js');

describe('Repo Size Extension', () => {
  beforeEach(() => {
    // Reset DOM
    document.body.innerHTML = `
      <div id="content"></div>
      <a href="#" id="settings-toggle">Settings</a>
      <div id="settings-panel" style="display:none">
        <input type="password" id="pat-input">
        <button id="save-token">Save</button>
        <button id="clear-token">Clear</button>
        <div id="settings-msg"></div>
      </div>
    `;

    // Reset Mocks
    jest.clearAllMocks();

    // Setup global vars in popup.js
    setupDOM();
  });

  describe('formatBytes', () => {
    test('formats 0 bytes correctly', () => {
      expect(formatBytes(0)).toBe('0 Bytes');
    });

    test('formats KB correctly', () => {
      expect(formatBytes(1024)).toBe('1 KB');
    });

    test('formats MB correctly', () => {
      expect(formatBytes(1024 * 1024)).toBe('1 MB');
    });

    test('handles decimals', () => {
      expect(formatBytes(1500)).toBe('1.46 KB'); // 1500 / 1024
    });
  });

  describe('displayError', () => {
    test('displays error message in content div', () => {
      displayError('Test Error');
      const content = document.getElementById('content');
      const errorDiv = content.querySelector('.error');

      expect(errorDiv).not.toBeNull();
      expect(errorDiv.textContent).toBe('Test Error');
    });

    test('handles newlines in error message', () => {
      displayError('Line 1\nLine 2');
      const errorDiv = document.querySelector('.error');
      // Style is now handled by CSS class, so we just verify the content and class existence
      expect(errorDiv.className).toBe('error');
      expect(errorDiv.textContent).toBe('Line 1\nLine 2');
    });
  });

  describe('displaySize', () => {
    test('displays repo size correctly', () => {
      const repoName = 'user/repo';
      const sizeInKb = 1024; // 1 MB

      displaySize(repoName, sizeInKb);

      const content = document.getElementById('content');
      expect(content.querySelector('#repo-name').textContent).toBe(repoName);

      const values = content.querySelectorAll('.value');
      // 1024 KB = 1048576 Bytes
      expect(values[0].textContent).toBe('1,048,576 Bytes'); // Raw
      expect(values[1].textContent).toBe('1024.00 KB'); // KB
      expect(values[2].textContent).toBe('1.00 MB'); // MB
      expect(values[3].textContent).toBe('0.00 GB'); // GB

      // Best fit
      expect(values[4].textContent).toBe('1 MB');
    });
  });

  describe('init', () => {
    test('shows error if no active tab found', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) => cb([]));

      await init();

      const errorDiv = document.querySelector('.error');
      expect(errorDiv.textContent).toBe('No active tab found.');
    });

    test('shows error if not a GitHub url', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) => cb([{ url: 'https://google.com' }]));

      await init();

      const errorDiv = document.querySelector('.error');
      expect(errorDiv.textContent).toBe('Not a GitHub repository.');
    });

    test('fetches and displays size for valid public repo', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) =>
        cb([{ url: 'https://github.com/user/repo' }])
      );
      chrome.storage.sync.get.mockImplementation((keys, cb) => cb({})); // No token

      global.fetch.mockResolvedValue({
        ok: true,
        json: async () => ({ full_name: 'user/repo', size: 500 })
      });

      await init();

      const repoName = document.getElementById('repo-name');
      expect(repoName).not.toBeNull();
      expect(repoName.textContent).toBe('user/repo');
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/user/repo',
        expect.objectContaining({
          headers: {}
        })
      );
    });

    test('uses PAT if available', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) =>
        cb([{ url: 'https://github.com/user/private-repo' }])
      );
      chrome.storage.sync.get.mockImplementation((keys, cb) => cb({ github_pat: 'secret_token' }));

      global.fetch.mockResolvedValue({
        ok: true,
        json: async () => ({ full_name: 'user/private-repo', size: 100 })
      });

      await init();

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('repos/user/private-repo'),
        expect.objectContaining({
          headers: { Authorization: 'token secret_token' }
        })
      );
    });

    test('handles 404 (Private/Not Found) without token', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) =>
        cb([{ url: 'https://github.com/user/unknown' }])
      );
      chrome.storage.sync.get.mockImplementation((keys, cb) => cb({}));

      global.fetch.mockResolvedValue({
        ok: false,
        status: 404
      });

      await init();

      const errorDiv = document.querySelector('.error');
      expect(errorDiv.textContent).toContain('Repository not found (or private)');
      expect(errorDiv.textContent).toContain('configure PAT');
    });

    test('handles 403 (Rate Limit)', async () => {
      chrome.tabs.query.mockImplementation((obj, cb) =>
        cb([{ url: 'https://github.com/user/repo' }])
      );
      chrome.storage.sync.get.mockImplementation((keys, cb) => cb({}));

      global.fetch.mockResolvedValue({
        ok: false,
        status: 403
      });

      await init();

      const errorDiv = document.querySelector('.error');
      expect(errorDiv.textContent).toContain('API Rate Limit exceeded');
    });
  });
});
