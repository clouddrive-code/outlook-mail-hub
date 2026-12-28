const token = location.pathname.split('/').filter(Boolean).at(-1);
const emailContainer = document.getElementById('emails');
const refreshButton = document.getElementById('refresh');
const mailboxAddress = document.getElementById('mailbox');
const copyEmailButton = document.getElementById('copy-email');
const mailDetails = new Map();
let openMailId = null;
let refreshing = false;
let toastTimer;

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
}

async function copyText(value, successMessage) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(successMessage);
  } catch {
    showToast('复制失败，请检查浏览器权限');
  }
}

function formatListDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function formatFullDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

// Only plain http(s) links ever become clickable. Everything from the
// mail body is inserted as text nodes — raw HTML is never injected, and
// images/scripts/forms are dropped, so a hostile message cannot run
// code, track opens, or phish through a javascript:/data: URL.
function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function appendLink(parent, url, label) {
  const anchor = document.createElement('a');
  anchor.href = url.href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.textContent = label || url.hostname;
  parent.append(anchor);
}

function appendTextWithLinks(parent, text) {
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const raw = match[0].replace(/[)\]}>.,;:!?，。；：！？]+$/, '');
    const url = safeHttpUrl(raw);
    if (url) appendLink(parent, url, raw);
    else parent.append(document.createTextNode(raw));
    if (raw.length < match[0].length) {
      parent.append(document.createTextNode(match[0].slice(raw.length)));
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'IMG', 'FORM',
  'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'LINK', 'META', 'TITLE',
  'HEAD', 'NOSCRIPT', 'VIDEO', 'AUDIO', 'CANVAS',
]);
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'TABLE',
  'UL', 'OL', 'PRE', 'HR',
]);

function appendHtmlAsSafeText(parent, node) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      appendTextWithLinks(parent, child.textContent);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE || SKIP_TAGS.has(child.tagName)) continue;
    if (child.tagName === 'BR') {
      parent.append(document.createTextNode('\n'));
    } else if (child.tagName === 'A') {
      const url = safeHttpUrl(child.getAttribute('href') || '');
      const label = (child.textContent || '').trim();
      if (url) appendLink(parent, url, label || url.hostname);
      else if (label) parent.append(document.createTextNode(label));
    } else if (child.tagName === 'TD' || child.tagName === 'TH') {
      appendHtmlAsSafeText(parent, child);
      parent.append(document.createTextNode('  '));
    } else {
      appendHtmlAsSafeText(parent, child);
      if (BLOCK_TAGS.has(child.tagName)) parent.append(document.createTextNode('\n'));
    }
  }
}

function renderBody(detail) {
  const body = document.createElement('div');
  body.className = 'detail-body';
  if (detail.bodyContentType === 'html') {
    const parsed = new DOMParser().parseFromString(detail.body || '', 'text/html');
    appendHtmlAsSafeText(body, parsed.body);
  } else {
    appendTextWithLinks(body, detail.body || '');
  }
  // Collapse the blank lines block markup tends to leave behind.
  for (const node of body.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      node.textContent = node.textContent.replace(/\n{3,}/g, '\n\n');
    }
  }
  if (!body.textContent.trim()) body.textContent = '（无正文）';
  return body;
}

function renderDetailPanel(panel, detail) {
  panel.replaceChildren();
  const meta = document.createElement('p');
  meta.className = 'detail-meta';
  const sender = [detail.from?.name, detail.from?.address].filter(Boolean).join(' · ') || '未知发件人';
  meta.textContent = `${sender} · ${formatFullDate(detail.receivedDateTime)}${detail.folder === 'junkemail' ? ' · 垃圾箱' : ''}`;
  panel.append(meta, renderBody(detail));
}

function setRowOpen(article, open) {
  article.classList.toggle('open', open);
  article.querySelector('.email-main')?.setAttribute('aria-expanded', String(open));
  const panel = article.querySelector('.email-detail');
  if (panel) panel.hidden = !open;
}

async function toggleMailDetail(messageId, article) {
  if (openMailId === messageId) {
    openMailId = null;
    setRowOpen(article, false);
    return;
  }
  const previous = emailContainer.querySelector('.email.open');
  if (previous && previous !== article) setRowOpen(previous, false);
  openMailId = messageId;
  setRowOpen(article, true);
  const panel = article.querySelector('.email-detail');

  if (mailDetails.has(messageId)) {
    renderDetailPanel(panel, mailDetails.get(messageId));
    return;
  }
  const loading = document.createElement('p');
  loading.className = 'message';
  loading.textContent = '正在读取邮件...';
  panel.replaceChildren(loading);
  try {
    const url = new URL(`/s/${encodeURIComponent(token)}/email`, location.origin);
    url.searchParams.set('id', messageId);
    const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) throw new Error(result?.error?.message || '无法读取这封邮件');
    mailDetails.set(messageId, result.data);
    if (openMailId === messageId) renderDetailPanel(panel, result.data);
  } catch (error) {
    if (openMailId !== messageId) return;
    const message = document.createElement('p');
    message.className = 'message';
    message.textContent = error.message || '无法读取这封邮件';
    panel.replaceChildren(message);
  }
}

function renderEmails(data) {
  mailboxAddress.textContent = data.email;
  copyEmailButton.disabled = !data.email;
  copyEmailButton.onclick = data.email
    ? () => copyText(data.email, '邮箱地址已复制')
    : null;
  document.getElementById('mail-count').textContent = `${data.items.length} 封`;
  if (openMailId && !data.items.some((mail) => mail.id === openMailId)) openMailId = null;

  if (!data.items.length) {
    emailContainer.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'message';
    empty.textContent = '暂无邮件';
    emailContainer.append(empty);
    return;
  }

  emailContainer.replaceChildren(...data.items.map((mail) => {
    const article = document.createElement('article');
    article.className = 'email';
    const isOpen = openMailId === mail.id;
    if (isOpen) article.classList.add('open');

    const row = document.createElement('div');
    row.className = 'email-row';

    // The whole row is the tap target: select a mail, read the mail.
    // No preview summary in between.
    const main = document.createElement('button');
    main.className = 'email-main';
    main.type = 'button';
    main.setAttribute('aria-expanded', String(isOpen));
    const text = document.createElement('span');
    text.className = 'email-text';
    const subjectLine = document.createElement('span');
    subjectLine.className = 'subject-line';
    const subject = document.createElement('span');
    subject.className = 'subject';
    subject.textContent = mail.subject || '(无主题)';
    subjectLine.append(subject);
    if (mail.folder === 'junkemail') {
      const badge = document.createElement('span');
      badge.className = 'badge-junk';
      badge.textContent = '垃圾箱';
      subjectLine.append(badge);
    }
    const sender = document.createElement('span');
    sender.className = 'sender';
    sender.textContent = [mail.from?.name, mail.from?.address].filter(Boolean).join(' · ') || '未知发件人';
    text.append(subjectLine, sender);
    const chevron = document.createElement('span');
    chevron.className = 'chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.textContent = '›';
    main.append(text, chevron);
    main.addEventListener('click', () => toggleMailDetail(mail.id, article));

    const side = document.createElement('div');
    side.className = 'email-side';
    const date = document.createElement('time');
    date.className = 'date';
    date.textContent = formatListDate(mail.receivedDateTime);
    side.append(date);
    if (mail.verificationCode) {
      const code = document.createElement('button');
      code.className = 'email-code';
      code.type = 'button';
      code.textContent = mail.verificationCode;
      code.title = '复制验证码';
      code.addEventListener('click', () => copyText(mail.verificationCode, '验证码已复制'));
      side.append(code);
    }
    row.append(main, side);

    const detailPanel = document.createElement('section');
    detailPanel.className = 'email-detail';
    detailPanel.hidden = !isOpen;
    if (isOpen && mailDetails.has(mail.id)) {
      renderDetailPanel(detailPanel, mailDetails.get(mail.id));
    } else if (isOpen) {
      const loading = document.createElement('p');
      loading.className = 'message';
      loading.textContent = '正在读取邮件...';
      detailPanel.append(loading);
    }
    article.append(row, detailPanel);
    return article;
  }));
}

async function refreshEmails(manual = false) {
  if (refreshing || (!manual && document.hidden)) return;
  refreshing = true;
  refreshButton.disabled = true;
  refreshButton.lastElementChild.textContent = '刷新中';
  try {
    const response = await fetch(`/s/${encodeURIComponent(token)}/data`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) throw new Error(result?.error?.message || '收码链接无效或已禁用');
    renderEmails(result.data);
    document.getElementById('updated').textContent = `更新于 ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    emailContainer.replaceChildren();
    const message = document.createElement('p');
    message.className = 'message';
    message.textContent = error.message || '暂时无法读取邮件，请稍后重试';
    emailContainer.append(message);
    mailboxAddress.textContent = '邮箱不可用';
    copyEmailButton.disabled = true;
    document.getElementById('mail-count').textContent = '0 封';
  } finally {
    refreshing = false;
    refreshButton.disabled = false;
    refreshButton.lastElementChild.textContent = '刷新';
  }
}

refreshButton.addEventListener('click', () => refreshEmails(true));
refreshEmails(true);
setInterval(() => refreshEmails(), 10000);
