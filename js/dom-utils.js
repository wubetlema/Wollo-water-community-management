// dom-utils.js — Safe DOM construction helpers
// All functions that place user-controlled content into the page MUST go
// through one of these helpers instead of raw string interpolation into innerHTML.
//
// Rule: innerHTML is only used in renderer functions that build
// structural markup (tags, classes). Every user-controlled VALUE must be
// wrapped in esc() before it enters any template string.
//
// For dynamic single-node insertions (e.g. setting one cell's text),
// prefer setTextContent() / createEl() so there is no HTML parsing at all.

'use strict';

/**
 * Escape HTML special characters in a value that will be injected into a
 * template-string innerHTML context. Returns a string safe to place between
 * HTML tags or inside a quoted attribute.
 *
 * This function is already defined in app.js as `esc`; this copy is kept here
 * so dom-utils can be used in isolation or in tests without the full app.
 */
function escHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/**
 * Set the text content of an element safely (no HTML parsing).
 * @param {Element} el
 * @param {string|number|null|undefined} value
 */
function setTextContent(el, value) {
  el.textContent = value ?? '';
}

/**
 * Create an element, optionally set its className and text content.
 * Returns the element so it can be chained/appended.
 * @param {string} tag
 * @param {object} [opts]  { className, text, attrs }
 * @returns {HTMLElement}
 */
function createEl(tag, opts = {}) {
  const el = document.createElement(tag);
  if (opts.className) el.className = opts.className;
  if (opts.text != null) el.textContent = opts.text;
  if (opts.attrs) {
    for (const [attr, val] of Object.entries(opts.attrs)) {
      el.setAttribute(attr, val);
    }
  }
  return el;
}

/**
 * Build a notification card using DOM APIs — no innerHTML, no escaping needed.
 * Returns a fully constructed <article> element.
 * @param {object} notification
 * @param {Function} onMarkRead   callback(notification) when "Mark read" is clicked
 */
function buildNotificationCard(notification, onMarkRead) {
  const article = createEl('article', { className: 'notice-card' });
  article.setAttribute('role', 'article');

  const icon = createEl('div', {
    className: 'notice-icon',
    text: notification.readAt ? '✓' : '●',
    attrs: { 'aria-hidden': 'true' }
  });

  const body = createEl('div');

  const h3 = createEl('h3', { text: notification.title });
  const p = createEl('p', { text: notification.body });
  const small = createEl('small');
  small.textContent = typeof timeLabel === 'function' ? timeLabel(notification.createdAt) : notification.createdAt;

  body.append(h3, p, small);
  article.append(icon, body);

  if (!notification.readAt) {
    const btn = createEl('button', {
      className: 'text-link',
      text: typeof t === 'function' ? t('Mark read') : 'Mark read',
      attrs: { type: 'button' }
    });
    btn.addEventListener('click', () => onMarkRead(notification));
    article.append(btn);
  }

  return article;
}

/**
 * Build a stat card DOM node entirely via DOM APIs.
 * @param {string} label
 * @param {string|number} value
 * @param {string} note
 * @param {'':'warm':'red':'blue'} iconClass
 * @param {string} icon
 */
function buildStatCard(label, value, note, iconClass, icon) {
  const article = createEl('article', { className: 'stat-card' });

  const top = createEl('div', { className: 'stat-top' });
  setTextContent(top, label);
  if (icon) {
    const ic = createEl('span', {
      className: `stat-icon${iconClass ? ` ${iconClass}` : ''}`,
      text: icon,
      attrs: { 'aria-hidden': 'true' }
    });
    top.append(ic);
  }

  const val = createEl('div', { className: 'stat-value', text: value ?? '0' });
  const noteEl = createEl('div', { className: 'stat-note', text: note ?? '' });

  article.append(top, val, noteEl);
  return article;
}

/**
 * Build a table row using DOM APIs — prevents any user data from being
 * parsed as HTML even if escaping was accidentally omitted.
 * @param {string[]} cells — plain text values
 * @param {string[]} [cellClasses] — optional class per cell
 * @returns {HTMLTableRowElement}
 */
function buildTableRow(cells, cellClasses = []) {
  const tr = document.createElement('tr');
  cells.forEach((cell, i) => {
    const td = document.createElement('td');
    // Safe: textContent never interprets HTML.
    td.textContent = cell ?? '';
    if (cellClasses[i]) td.className = cellClasses[i];
    tr.append(td);
  });
  return tr;
}

/**
 * Render an empty state message safely into a container.
 * @param {Element} container
 * @param {string} title
 * @param {string} body
 */
function renderEmptyState(container, title, body) {
  container.innerHTML = '';
  const wrap = createEl('div', { className: 'empty-state' });
  const icon = createEl('div', { text: '◌', attrs: { 'aria-hidden': 'true' } });
  const h = createEl('b', { text: title });
  const p = createEl('p', { text: body });
  wrap.append(icon, h, p);
  container.append(wrap);
}

/**
 * Build a loading placeholder safely.
 * @param {string} message
 * @returns {HTMLElement}
 */
function buildLoadingState(message) {
  const wrap = createEl('div', { className: 'loading-row', attrs: { 'aria-live': 'polite', 'aria-busy': 'true' } });
  const spinner = createEl('span', { className: 'loading-spinner', attrs: { 'aria-hidden': 'true' } });
  const label = createEl('span', { text: message || 'Loading…' });
  wrap.append(spinner, label);
  return wrap;
}

window.DomUtils = {
  escHtml,
  setTextContent,
  createEl,
  buildNotificationCard,
  buildStatCard,
  buildTableRow,
  renderEmptyState,
  buildLoadingState,
};
