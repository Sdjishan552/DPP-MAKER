/* ==========================================================================
   Math Print Studio — Application Logic
   Handles: multi-format import (xlsx/xls/csv/json) with header-aware column
   mapping, MCQ + short-answer question types, section management with drag
   reorder, live search/filter, duplicate detection, print customization
   (paper size, option columns, font size, color theme, TOC, answer key),
   session autosave/restore, and toast notifications.
   ========================================================================== */

const STORAGE_KEY = 'mathPrintStudio.session.v1';
const THEME_KEY = 'mathPrintStudio.uiTheme';

const state = {
  files: [],           // { id, name, questions[], interceptionHeading }
  settings: {
    title: 'Mathematics Question Bank',
    subtitle: 'Practice Paper Compilation',
    autoReindex: true,
    paperSize: 'a4',
    optionColumns: 2,
    baseFontSize: 11,
    printTheme: 'color',
    includeAnswerKey: false,
    includeContents: false,
    searchTerm: '',
    filterType: 'all'
  }
};

let dom = {};
let autosaveTimer = null;

/* --------------------------------- Init --------------------------------- */

document.addEventListener('DOMContentLoaded', () => {
  cacheDom();
  applyUiTheme(localStorage.getItem(THEME_KEY) || 'light');
  bindEvents();
  checkForSavedSession();
  syncSettingsToInputs();
  renderQueue();
  renderBook();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
});

function cacheDom() {
  dom = {
    dropZone: document.getElementById('dropZone'),
    fileInput: document.getElementById('multiFileInput'),
    fileQueue: document.getElementById('fileQueue'),
    bookContainer: document.getElementById('bookContainer'),
    liveTitle: document.getElementById('liveBookTitle'),
    liveSubtitle: document.getElementById('liveBookSubtitle'),
    questionsList: document.getElementById('questionsList'),
    titleInput: document.getElementById('bookTitleInput'),
    subtitleInput: document.getElementById('bookSubtitleInput'),
    autoReindex: document.getElementById('autoReindex'),
    paperSize: document.getElementById('paperSizeSelect'),
    optionColumns: document.getElementById('optionColumnsSelect'),
    printTheme: document.getElementById('printThemeSelect'),
    fontSize: document.getElementById('fontSizeRange'),
    fontSizeVal: document.getElementById('fontSizeVal'),
    includeAnswerKey: document.getElementById('includeAnswerKey'),
    includeContents: document.getElementById('includeContents'),
    searchInput: document.getElementById('searchInput'),
    filterType: document.getElementById('filterTypeSelect'),
    statFiles: document.getElementById('statFiles'),
    statQuestions: document.getElementById('statQuestions'),
    statPages: document.getElementById('statPages'),
    statDuplicates: document.getElementById('statDuplicates'),
    themeToggle: document.getElementById('themeToggleBtn'),
    saveSessionBtn: document.getElementById('saveSessionBtn'),
    loadSessionInput: document.getElementById('loadSessionInput'),
    restoreBanner: document.getElementById('restoreBanner'),
    restoreBtn: document.getElementById('restoreBtn'),
    discardBtn: document.getElementById('discardRestoreBtn'),
    loadingOverlay: document.getElementById('loadingOverlay'),
    toastStack: document.getElementById('toastStack'),
    printBtn: document.getElementById('printBtn'),
    paperStyleTag: document.getElementById('paperStyleTag')
  };
}

/* ------------------------------ UI Theme --------------------------------- */

function applyUiTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  if (dom.themeToggle) {
    dom.themeToggle.innerHTML = theme === 'dark' ? sunIcon() : moonIcon();
  }
}

function toggleUiTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyUiTheme(next);
}

/* -------------------------------- Events --------------------------------- */

function bindEvents() {
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((evt) => {
    dom.dropZone.addEventListener(evt, preventDefaults);
    document.body.addEventListener(evt, preventDefaults);
  });
  ['dragenter', 'dragover'].forEach((evt) =>
    dom.dropZone.addEventListener(evt, () => dom.dropZone.classList.add('drop-zone-active'))
  );
  ['dragleave', 'drop'].forEach((evt) =>
    dom.dropZone.addEventListener(evt, () => dom.dropZone.classList.remove('drop-zone-active'))
  );
  dom.dropZone.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
  dom.dropZone.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', function () {
    handleFiles(this.files);
    this.value = '';
  });

  dom.titleInput.addEventListener('input', () => {
    state.settings.title = dom.titleInput.value;
    dom.liveTitle.innerText = state.settings.title || 'Mathematics Bank';
    scheduleAutosave();
  });
  dom.subtitleInput.addEventListener('input', () => {
    state.settings.subtitle = dom.subtitleInput.value;
    dom.liveSubtitle.innerText = state.settings.subtitle || '';
    scheduleAutosave();
  });

  dom.autoReindex.addEventListener('change', () => {
    state.settings.autoReindex = dom.autoReindex.checked;
    renderBook();
    scheduleAutosave();
  });
  dom.paperSize.addEventListener('change', () => {
    state.settings.paperSize = dom.paperSize.value;
    applyPaperSize();
    scheduleAutosave();
  });
  dom.optionColumns.addEventListener('change', () => {
    state.settings.optionColumns = parseInt(dom.optionColumns.value, 10);
    renderBook();
    scheduleAutosave();
  });
  dom.printTheme.addEventListener('change', () => {
    state.settings.printTheme = dom.printTheme.value;
    renderBook();
    scheduleAutosave();
  });
  dom.fontSize.addEventListener('input', () => {
    state.settings.baseFontSize = parseFloat(dom.fontSize.value);
    dom.fontSizeVal.textContent = state.settings.baseFontSize + 'pt';
    renderBook();
    scheduleAutosave();
  });
  dom.includeAnswerKey.addEventListener('change', () => {
    state.settings.includeAnswerKey = dom.includeAnswerKey.checked;
    renderBook();
    scheduleAutosave();
  });
  dom.includeContents.addEventListener('change', () => {
    state.settings.includeContents = dom.includeContents.checked;
    renderBook();
    scheduleAutosave();
  });
  dom.searchInput.addEventListener('input', () => {
    state.settings.searchTerm = dom.searchInput.value.trim().toLowerCase();
    renderBook();
  });
  dom.filterType.addEventListener('change', () => {
    state.settings.filterType = dom.filterType.value;
    renderBook();
  });

  dom.themeToggle.addEventListener('click', toggleUiTheme);
  dom.saveSessionBtn.addEventListener('click', downloadSessionFile);
  dom.loadSessionInput.addEventListener('change', function () {
    if (this.files[0]) importSessionFile(this.files[0]);
    this.value = '';
  });
  dom.restoreBtn.addEventListener('click', restoreSession);
  dom.discardBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    dom.restoreBanner.classList.add('hidden');
  });
  dom.printBtn.addEventListener('click', () => window.print());

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      downloadSessionFile();
    }
  });
}

function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

/* ------------------------------ File intake ------------------------------ */

function handleFiles(fileList) {
  const files = Array.from(fileList);
  if (!files.length) return;
  showLoading(true);

  // Process sequentially with a tiny yield so the spinner can paint before
  // heavy parsing (large spreadsheets) blocks the main thread.
  let i = 0;
  function next() {
    if (i >= files.length) {
      showLoading(false);
      renderQueue();
      renderBook();
      scheduleAutosave();
      return;
    }
    const file = i === files.length - 1;
    processOneFile(files[i]).finally(() => {
      i += 1;
      setTimeout(next, 0);
    });
  }
  next();
}

function processOneFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    return processSpreadsheet(file);
  }
  if (ext === 'json') {
    return processJson(file);
  }
  toast(`Unsupported file type: ${file.name}`, 'error');
  return Promise.resolve();
}

function processSpreadsheet(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    const ext = file.name.split('.').pop().toLowerCase();
    reader.onload = (e) => {
      try {
        let workbook;
        if (ext === 'csv') {
          workbook = XLSX.read(e.target.result, { type: 'string' });
        } else {
          workbook = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        }
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        const questions = mapRowsToQuestions(rows);
        addFileToRegistry(file.name, questions);
      } catch (err) {
        toast(`Could not read ${file.name}: ${err.message}`, 'error');
      }
      resolve();
    };
    reader.onerror = () => { toast(`Failed to read ${file.name}`, 'error'); resolve(); };
    if (ext === 'csv') reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  });
}

function processJson(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const raw = JSON.parse(e.target.result);
        const list = Array.isArray(raw) ? raw : (raw.questions || []);
        const questions = list.map((item, idx) => {
          if (Array.isArray(item)) {
            return normalizeQuestion({
              id: item[0], q: item[1], a: item[2], b: item[3],
              c: item[4], d: item[5], e: item[6], answer: item[7],
              type: item[8], tag: item[9]
            }, idx);
          }
          return normalizeQuestion({
            id: item.serialNo || item.id,
            q: item.question || item.q,
            a: item.optionA || item.a,
            b: item.optionB || item.b,
            c: item.optionC || item.c,
            d: item.optionD || item.d,
            e: item.optionE || item.e,
            answer: item.answer || item.correctAnswer,
            type: item.type,
            tag: item.tag || item.category
          }, idx);
        });
        addFileToRegistry(file.name, questions);
      } catch (err) {
        toast(`Error parsing JSON in ${file.name}`, 'error');
      }
      resolve();
    };
    reader.onerror = () => { toast(`Failed to read ${file.name}`, 'error'); resolve(); };
    reader.readAsText(file);
  });
}

/* Header-aware column mapping. Falls back to legacy fixed column order
   (Serial, Question, A, B, C, D, E) if no recognizable header is found,
   so old spreadsheets built for the original app still work unmodified. */
const HEADER_ALIASES = {
  id: ['id', 'serial', 'serialno', 'sno', 'no', 's.no', 'sr.no'],
  q: ['question', 'questiontext', 'q'],
  a: ['optiona', 'option a', 'a'],
  b: ['optionb', 'option b', 'b'],
  c: ['optionc', 'option c', 'c'],
  d: ['optiond', 'option d', 'd'],
  e: ['optione', 'option e', 'e'],
  answer: ['answer', 'correctanswer', 'ans', 'key'],
  type: ['type', 'qtype', 'questiontype'],
  tag: ['tag', 'category', 'topic']
};

function normalizeHeaderCell(v) {
  return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function mapRowsToQuestions(rows) {
  if (!rows || rows.length < 2) return [];
  const header = (rows[0] || []).map((c) => normalizeHeaderCell(c));
  const colIndex = {};
  Object.keys(HEADER_ALIASES).forEach((key) => {
    const aliases = HEADER_ALIASES[key].map(normalizeHeaderCell);
    const idx = header.findIndex((h) => h && aliases.includes(h));
    if (idx !== -1) colIndex[key] = idx;
  });
  const headerRecognized = colIndex.q !== undefined;

  const questions = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    let raw;
    if (headerRecognized) {
      raw = {
        id: colIndex.id !== undefined ? row[colIndex.id] : '',
        q: colIndex.q !== undefined ? row[colIndex.q] : '',
        a: colIndex.a !== undefined ? row[colIndex.a] : '',
        b: colIndex.b !== undefined ? row[colIndex.b] : '',
        c: colIndex.c !== undefined ? row[colIndex.c] : '',
        d: colIndex.d !== undefined ? row[colIndex.d] : '',
        e: colIndex.e !== undefined ? row[colIndex.e] : '',
        answer: colIndex.answer !== undefined ? row[colIndex.answer] : '',
        type: colIndex.type !== undefined ? row[colIndex.type] : '',
        tag: colIndex.tag !== undefined ? row[colIndex.tag] : ''
      };
    } else {
      // Legacy fixed order: Serial, Question, A, B, C, D, E, [Answer], [Type], [Tag]
      raw = { id: row[0], q: row[1], a: row[2], b: row[3], c: row[4], d: row[5], e: row[6], answer: row[7], type: row[8], tag: row[9] };
    }

    if (!raw.q && !raw.id) continue;
    questions.push(normalizeQuestion(raw, i));
  }
  return questions;
}

function normalizeQuestion(raw, fallbackIndex) {
  const type = String(raw.type || '').trim().toLowerCase();
  return {
    id: raw.id !== undefined && raw.id !== '' ? raw.id : fallbackIndex + 1,
    q: raw.q !== undefined ? String(raw.q) : '',
    a: raw.a !== undefined ? String(raw.a) : '',
    b: raw.b !== undefined ? String(raw.b) : '',
    c: raw.c !== undefined ? String(raw.c) : '',
    d: raw.d !== undefined ? String(raw.d) : '',
    e: raw.e !== undefined ? String(raw.e) : '',
    answer: raw.answer !== undefined ? String(raw.answer) : '',
    type: (type === 'short' || type === 'subjective') ? 'short' : 'mcq',
    tag: raw.tag !== undefined ? String(raw.tag) : ''
  };
}

function addFileToRegistry(name, questions) {
  state.files.push({
    id: Date.now() + Math.random().toString(36).slice(2, 7),
    name,
    questions,
    interceptionHeading: ''
  });
  toast(`Loaded ${questions.length} question${questions.length === 1 ? '' : 's'} from ${name}`, 'success');
}

/* ----------------------------- Queue actions ------------------------------ */

function clearAllFiles() {
  state.files = [];
  renderQueue();
  renderBook();
  scheduleAutosave();
}

function removeFile(id) {
  state.files = state.files.filter((f) => f.id !== id);
  renderQueue();
  renderBook();
  scheduleAutosave();
}

function moveFile(index, dir) {
  const target = index + dir;
  if (target < 0 || target >= state.files.length) return;
  const tmp = state.files[index];
  state.files[index] = state.files[target];
  state.files[target] = tmp;
  renderQueue();
  renderBook();
  scheduleAutosave();
}

function handleHeadingChange(index, value) {
  state.files[index].interceptionHeading = value;
  renderBook();
  scheduleAutosave();
}

let dragFromIndex = null;

function handleDragStart(index, e) {
  dragFromIndex = index;
  e.currentTarget.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
}
function handleDragEnd(e) {
  e.currentTarget.classList.remove('dragging');
}
function handleDragOverCard(e) {
  e.preventDefault();
  e.currentTarget.classList.add('drag-over');
}
function handleDragLeaveCard(e) {
  e.currentTarget.classList.remove('drag-over');
}
function handleDropCard(index, e) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  if (dragFromIndex === null || dragFromIndex === index) return;
  const moved = state.files.splice(dragFromIndex, 1)[0];
  state.files.splice(index, 0, moved);
  dragFromIndex = null;
  renderQueue();
  renderBook();
  scheduleAutosave();
}

/* ------------------------------ Rendering --------------------------------- */

function renderQueue() {
  const container = dom.fileQueue;
  if (state.files.length === 0) {
    container.className = 'empty-state';
    container.innerHTML = 'No components added yet. Drop your files above to begin.';
    return;
  }

  container.className = '';
  container.innerHTML = '';

  const dupMap = computeDuplicateMap();

  state.files.forEach((file, idx) => {
    const dupCount = file.questions.filter((q) => dupMap.get(normalizeText(q.q)) > 1).length;
    const mcqCount = file.questions.filter((q) => q.type === 'mcq').length;
    const shortCount = file.questions.length - mcqCount;

    const card = document.createElement('div');
    card.className = 'file-card';
    card.draggable = true;
    card.addEventListener('dragstart', (e) => handleDragStart(idx, e));
    card.addEventListener('dragend', handleDragEnd);
    card.addEventListener('dragover', handleDragOverCard);
    card.addEventListener('dragleave', handleDragLeaveCard);
    card.addEventListener('drop', (e) => handleDropCard(idx, e));

    card.innerHTML = `
      <div class="file-card-head">
        <div class="file-card-id">
          <span class="drag-handle" title="Drag to reorder">⠿</span>
          <span class="file-badge">${idx + 1}</span>
          <span class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>
        </div>
        <div class="file-card-actions">
          <span class="file-meta${dupCount ? ' dup-warn' : ''}">${mcqCount} MCQ · ${shortCount} short${dupCount ? ` · ${dupCount} dup` : ''}</span>
          <button class="tiny-btn" data-action="up" ${idx === 0 ? 'disabled' : ''} title="Move up">${chevronUp()}</button>
          <button class="tiny-btn" data-action="down" ${idx === state.files.length - 1 ? 'disabled' : ''} title="Move down">${chevronDown()}</button>
          <button class="tiny-btn danger" data-action="remove" title="Remove file">${trashIcon()}</button>
        </div>
      </div>
      <div class="file-card-body">
        <label class="field-label">${idx === 0 ? 'Heading before this section (optional)' : 'Banner between previous file and this one (optional)'}</label>
        <input type="text" class="text-input" placeholder="e.g., Section ${String.fromCharCode(65 + idx)}: Algebra Foundations" value="${escapeAttr(file.interceptionHeading)}" data-action="heading" />
      </div>
    `;

    card.querySelector('[data-action="up"]').addEventListener('click', () => moveFile(idx, -1));
    card.querySelector('[data-action="down"]').addEventListener('click', () => moveFile(idx, 1));
    card.querySelector('[data-action="remove"]').addEventListener('click', () => removeFile(file.id));
    card.querySelector('[data-action="heading"]').addEventListener('input', (e) => handleHeadingChange(idx, e.target.value));

    container.appendChild(card);
  });
}

function computeDuplicateMap() {
  const map = new Map();
  state.files.forEach((file) => {
    file.questions.forEach((q) => {
      const key = normalizeText(q.q);
      if (!key) return;
      map.set(key, (map.get(key) || 0) + 1);
    });
  });
  return map;
}

function normalizeText(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
}

function renderBook() {
  const list = dom.questionsList;
  list.innerHTML = '';

  const totalFiles = state.files.length;
  const allQuestions = [];
  state.files.forEach((f) => f.questions.forEach((q) => allQuestions.push(q)));

  if (totalFiles === 0) {
    dom.bookContainer.classList.add('hidden');
    updateStats(0, 0, 0);
    return;
  }

  const term = state.settings.searchTerm;
  const filterType = state.settings.filterType;
  const dupMap = computeDuplicateMap();

  function passesFilter(q) {
    if (filterType !== 'all' && q.type !== filterType) return false;
    if (term && !String(q.q).toLowerCase().includes(term)) return false;
    return true;
  }

  let globalIndex = 1;
  let renderedCount = 0;
  const tocRows = [];
  const answerRows = [];

  state.files.forEach((file) => {
    const visibleQs = file.questions.filter(passesFilter);
    if (visibleQs.length === 0 && !file.interceptionHeading) return;

    if (file.interceptionHeading && file.interceptionHeading.trim() !== '') {
      list.insertAdjacentHTML('beforeend', `<div class="section-divider">${escapeHtml(file.interceptionHeading.trim())}</div>`);
    }

    if (visibleQs.length) {
      const heading = file.interceptionHeading && file.interceptionHeading.trim() !== ''
        ? file.interceptionHeading.trim()
        : file.name;
      tocRows.push({ label: heading, count: visibleQs.length });
    }

    visibleQs.forEach((q) => {
      const serial = state.settings.autoReindex ? globalIndex++ : q.id;
      renderedCount++;
      const isDup = dupMap.get(normalizeText(q.q)) > 1;

      let bodyHtml;
      if (q.type === 'short') {
        bodyHtml = `<div class="answer-lines">${'<div class="rule-line"></div>'.repeat(3)}</div>`;
      } else {
        bodyHtml = `
          <div class="options-grid">
            <div class="option-item"><span class="option-label">(A)</span> ${escapeHtml(q.a)}</div>
            <div class="option-item"><span class="option-label">(B)</span> ${escapeHtml(q.b)}</div>
            <div class="option-item"><span class="option-label">(C)</span> ${escapeHtml(q.c)}</div>
            <div class="option-item"><span class="option-label">(D)</span> ${escapeHtml(q.d)}</div>
            ${q.e ? `<div class="option-item"><span class="option-label">(E)</span> ${escapeHtml(q.e)}</div>` : ''}
          </div>`;
      }

      const tagLine = (q.tag || isDup)
        ? `<div class="question-tags">${q.tag ? escapeHtml(q.tag) : ''}${q.tag && isDup ? ' · ' : ''}${isDup ? '⚠ possible duplicate' : ''}</div>`
        : '';

      list.insertAdjacentHTML('beforeend', `
        <div class="question-block">
          <div class="question-text"><span>Q.${serial}.</span> ${highlightTerm(q.q, term)}</div>
          ${tagLine}
          ${bodyHtml}
        </div>
      `);

      if (q.answer) answerRows.push({ serial, answer: q.answer });
    });
  });

  // Table of contents (prepended)
  if (state.settings.includeContents && tocRows.length) {
    const tocHtml = `
      <div class="toc-block">
        <h2>Contents</h2>
        ${tocRows.map((r) => `<div class="toc-row"><span>${escapeHtml(r.label)}</span><span class="toc-count">${r.count} question${r.count === 1 ? '' : 's'}</span></div>`).join('')}
      </div>`;
    list.insertAdjacentHTML('afterbegin', tocHtml);
  }

  // Answer key (appended)
  if (state.settings.includeAnswerKey && answerRows.length) {
    list.insertAdjacentHTML('beforeend', `
      <div class="answer-key-block">
        <h2>Answer Key</h2>
        <div class="answer-key-grid">
          ${answerRows.map((r) => `<div class="ak-item"><b>Q${r.serial}</b><span>${escapeHtml(r.answer)}</span></div>`).join('')}
        </div>
      </div>`);
  }

  dom.bookContainer.classList.remove('hidden');
  dom.bookContainer.classList.toggle('theme-color', state.settings.printTheme === 'color');
  dom.bookContainer.classList.toggle('theme-mono', state.settings.printTheme === 'mono');
  dom.bookContainer.style.setProperty('--opt-cols', state.settings.optionColumns);
  dom.bookContainer.style.setProperty('--base-fs', state.settings.baseFontSize + 'pt');

  updateStats(totalFiles, allQuestions.length, renderedCount, dupMap);

  if (window.MathJax && window.MathJax.typesetPromise) {
    MathJax.typesetPromise([dom.bookContainer]).catch(() => {});
  }
}

function highlightTerm(text, term) {
  const safe = escapeHtml(text);
  if (!term) return safe;
  const idx = safe.toLowerCase().indexOf(term.toLowerCase());
  if (idx === -1) return safe;
  return safe.slice(0, idx) + '<mark class="hit">' + safe.slice(idx, idx + term.length) + '</mark>' + safe.slice(idx + term.length);
}

function updateStats(totalFiles, totalQuestions, renderedCount, dupMap) {
  dom.statFiles.textContent = totalFiles;
  dom.statQuestions.textContent = totalQuestions;
  const perPage = 6; // rough heuristic for approximate page count
  dom.statPages.textContent = totalQuestions ? Math.max(1, Math.ceil(renderedCount / perPage)) : 0;
  let dupTotal = 0;
  if (dupMap) {
    dupMap.forEach((count) => { if (count > 1) dupTotal += count; });
  }
  dom.statDuplicates.textContent = dupTotal;
  dom.statDuplicates.closest('.stat-card').classList.toggle('warn', dupTotal > 0);
}

/* ---------------------------- Print settings ------------------------------ */

function applyPaperSize() {
  const size = state.settings.paperSize === 'letter' ? 'Letter' : 'A4';
  dom.paperStyleTag.textContent = `@media print { @page { size: ${size}; } }`;
}

/* ------------------------------- Sessions --------------------------------- */

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveSessionToLocalStorage, 500);
}

function serializeSession() {
  return JSON.stringify({ files: state.files, settings: state.settings, savedAt: Date.now() });
}

function saveSessionToLocalStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, serializeSession());
  } catch (err) {
    // Storage full or unavailable — fail silently, autosave is a convenience.
  }
}

function checkForSavedSession() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.files && parsed.files.length) {
      dom.restoreBanner.classList.remove('hidden');
      dom.restoreBanner.dataset.payload = raw;
    }
  } catch (err) { /* ignore corrupt data */ }
}

function restoreSession() {
  const raw = dom.restoreBanner.dataset.payload;
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    state.files = parsed.files || [];
    state.settings = Object.assign(state.settings, parsed.settings || {});
    syncSettingsToInputs();
    renderQueue();
    renderBook();
    dom.restoreBanner.classList.add('hidden');
    toast('Previous session restored', 'success');
  } catch (err) {
    toast('Could not restore session', 'error');
  }
}

function downloadSessionFile() {
  const blob = new Blob([serializeSession()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `math-print-session-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Session saved to file', 'success');
}

function importSessionFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      state.files = parsed.files || [];
      state.settings = Object.assign(state.settings, parsed.settings || {});
      syncSettingsToInputs();
      renderQueue();
      renderBook();
      scheduleAutosave();
      toast('Session loaded', 'success');
    } catch (err) {
      toast('That file does not look like a valid session', 'error');
    }
  };
  reader.readAsText(file);
}

function syncSettingsToInputs() {
  dom.titleInput.value = state.settings.title;
  dom.subtitleInput.value = state.settings.subtitle;
  dom.liveTitle.innerText = state.settings.title || 'Mathematics Bank';
  dom.liveSubtitle.innerText = state.settings.subtitle || '';
  dom.autoReindex.checked = state.settings.autoReindex;
  dom.paperSize.value = state.settings.paperSize;
  dom.optionColumns.value = String(state.settings.optionColumns);
  dom.printTheme.value = state.settings.printTheme;
  dom.fontSize.value = state.settings.baseFontSize;
  dom.fontSizeVal.textContent = state.settings.baseFontSize + 'pt';
  dom.includeAnswerKey.checked = state.settings.includeAnswerKey;
  dom.includeContents.checked = state.settings.includeContents;
  applyPaperSize();
}

/* -------------------------------- Toasts ----------------------------------- */

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  dom.toastStack.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.3s ease';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 3200);
}

function showLoading(isLoading) {
  dom.loadingOverlay.classList.toggle('hidden', !isLoading);
}

/* -------------------------------- Helpers ---------------------------------- */

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

function chevronUp() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15l7-7 7 7"/></svg>'; }
function chevronDown() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 9l-7 7-7-7"/></svg>'; }
function trashIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0-1 14a2 2 0 01-2 2H7a2 2 0 01-2-2L4 6h16z"/></svg>'; }
function sunIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'; }
function moonIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z"/></svg>'; }

// Expose the few handlers referenced from inline attributes we kept (none by
// default — all wiring above is done via addEventListener — but clearAllFiles
// is bound directly in HTML for simplicity).
window.clearAllFiles = clearAllFiles;