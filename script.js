/* ============================================================
   UPSC CONTENT ORGANIZER — script.js
   PDF.js + Tesseract.js + Claude AI Classification
   ============================================================ */

// ── Configure PDF.js worker ─────────────────────────────────
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

// ── State ────────────────────────────────────────────────────
const state = {
  queue: [],          // { id, file, name, size, type }
  organized: {},      // { subjectKey: { label, icon, topics: { topicKey: TopicData } } }
  activeFilter: 'all',
  searchTerm: '',
};

// ── Subject Config ────────────────────────────────────────────
const SUBJECTS = {
  polity:      { label: 'Polity & Governance',        icon: '⚖️', color: 'teal' },
  economy:     { label: 'Economy',                    icon: '📈', color: 'gold' },
  history:     { label: 'History',                    icon: '🏛️', color: 'rust' },
  geography:   { label: 'Geography',                  icon: '🌍', color: 'green' },
  environment: { label: 'Environment & Ecology',      icon: '🌿', color: 'green' },
  science:     { label: 'Science & Technology',       icon: '🔬', color: 'blue' },
  ir:          { label: 'International Relations',    icon: '🌐', color: 'violet' },
  ethics:      { label: 'Ethics & Integrity',         icon: '🧭', color: 'rose' },
  security:    { label: 'Security & Defence',         icon: '🛡️', color: 'slate' },
  misc:        { label: 'General / Current Affairs',  icon: '📰', color: 'misc' },
};

// ── DOM refs ─────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const dropZone       = $('dropZone');
const fileInput      = $('fileInput');
const queuePanel     = $('queuePanel');
const queueList      = $('queueList');
const processBtn     = $('processBtn');
const clearQueueBtn  = $('clearQueueBtn');
const progressWrap   = $('progressWrap');
const progressFill   = $('progressFill');
const progressLabel  = $('progressLabel');
const progressSub    = $('progressSub');
const dashboard      = $('dashboard');
const uploadSection  = $('uploadSection');
const contentArea    = $('contentArea');
const subjectFilter  = $('subjectFilter');
const topicSearch    = $('topicSearch');
const searchClear    = $('searchClear');
const headerStats    = $('headerStats');
const emptyState     = $('emptyState');

// ── File Upload Handlers ─────────────────────────────────────
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  handleFiles([...e.dataTransfer.files]);
});
dropZone.addEventListener('click', e => {
  if (e.target === dropZone || e.target.classList.contains('upload-icon') ||
      e.target.classList.contains('upload-title') || e.target.classList.contains('upload-sub')) {
    fileInput.click();
  }
});
fileInput.addEventListener('change', () => handleFiles([...fileInput.files]));

function handleFiles(files) {
  const allowed = files.filter(f =>
    ['application/pdf','image/jpeg','image/png','image/jpg'].includes(f.type)
  );
  if (allowed.length < files.length) {
    showToast(`${files.length - allowed.length} unsupported file(s) skipped.`, 'error');
  }
  allowed.forEach(f => {
    if (!state.queue.find(q => q.name === f.name && q.size === f.size)) {
      state.queue.push({ id: crypto.randomUUID(), file: f, name: f.name, size: f.size, type: f.type });
    }
  });
  renderQueue();
}

function renderQueue() {
  if (!state.queue.length) {
    queuePanel.style.display = 'none';
    return;
  }
  queuePanel.style.display = 'block';
  queueList.innerHTML = state.queue.map(item => `
    <div class="queue-item" data-id="${item.id}">
      <span class="queue-item-icon">${item.type === 'application/pdf' ? '📄' : '🖼️'}</span>
      <span class="queue-item-name" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
      <span class="queue-item-size">${formatSize(item.size)}</span>
      <button class="queue-item-remove" onclick="removeFromQueue('${item.id}')">✕</button>
    </div>
  `).join('');
}

window.removeFromQueue = id => {
  state.queue = state.queue.filter(q => q.id !== id);
  renderQueue();
};

clearQueueBtn.addEventListener('click', () => { state.queue = []; renderQueue(); });
$('addMoreBtn')?.addEventListener('click', () => fileInput.click());

// ── Process Files ────────────────────────────────────────────
processBtn.addEventListener('click', async () => {
  if (!state.queue.length) return;
  processBtn.disabled = true;
  setProgress(0, 'Starting extraction…', '');
  progressWrap.style.display = 'block';
  uploadSection.style.display = 'none';

  const totalFiles = state.queue.length;
  const extractedChunks = []; // { filename, text }

  for (let i = 0; i < totalFiles; i++) {
    const item = state.queue[i];
    const pct = Math.round((i / totalFiles) * 45);
    setProgress(pct, `Extracting: ${item.name}`, `File ${i+1} of ${totalFiles}`);

    try {
      let text = '';
      if (item.type === 'application/pdf') {
        text = await extractPDF(item.file);
      } else {
        text = await extractImage(item.file);
      }
      if (text.trim().length > 20) {
        extractedChunks.push({ filename: item.name, text: text.trim() });
      }
    } catch(err) {
      console.error('Extraction error:', item.name, err);
    }
  }

  if (!extractedChunks.length) {
    showToast('No readable content found in uploaded files.', 'error');
    resetToUpload();
    return;
  }

  setProgress(50, 'Sending to Claude AI for classification…', 'Analysing subjects & topics');

  try {
    const organized = await classifyWithClaude(extractedChunks);
    mergeIntoState(organized);
    setProgress(95, 'Rendering dashboard…', 'Almost done');
    await sleep(400);
    setProgress(100, 'Done!', '');
    await sleep(500);
    showDashboard();
  } catch(err) {
    console.error('Classification error:', err);
    showToast('AI classification failed. Please try again.', 'error');
    resetToUpload();
  }
});

// ── PDF Extraction ────────────────────────────────────────────
async function extractPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';
  for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const pageText = content.items.map(i => i.str).join(' ');
    fullText += pageText + '\n';
  }
  return fullText;
}

// ── Image OCR ────────────────────────────────────────────────
async function extractImage(file) {
  try {
    const result = await Tesseract.recognize(file, 'eng', {
      logger: () => {}
    });
    return result.data.text;
  } catch(e) {
    console.error('OCR failed:', e);
    return '';
  }
}

// ── Claude AI Classification ──────────────────────────────────
async function classifyWithClaude(chunks) {
  // Build the combined text (truncate to avoid huge context)
  const combined = chunks.map(c =>
  `=== FILE: ${c.filename} ===\n${c.text.substring(0, 30000)}`
).join('\n\n');

  const prompt = `You are an expert UPSC content organizer and note maker.

You are NOT a summarizer. keep the information relevant to UPSC exam preparation. Your task is to read the provided content and classify it into structured notes under relevant UPSC subjects and topics.

Your job is to preserve 95-100% of the information while converting content into structured UPSC notes.
You have received text extracted from study materials (PDFs, images of articles, notes, magazines, PIB summaries).

Your task:
1. Read ALL the content carefully.
2. Classify it into UPSC subjects: polity, economy, history, geography, environment, science, ir (International Relations), ethics, security, misc.
3. Within each subject, identify DISTINCT topics (be specific, e.g., "Electoral Bonds Scheme", "PM POSHAN Scheme", "Article 370", "Western Disturbances").
4. For topics that appear in MULTIPLE files, MERGE the information — combine all facts from all sources without duplication.
5. Format each topic as structured UPSC notes.

Return ONLY a valid JSON object (no markdown, no explanation, just raw JSON) with this exact structure:
{
  "subjects": {
    "polity": {
      "topics": [
        {
          "title": "Topic Name",
          "intro": "One or two sentence introduction to the topic.",
          "keyPoints": ["Point 1", "Point 2", "Point 3"],
          "importantFacts": ["Fact/Data 1 with numbers", "Fact/Data 2"],
          "upscRelevance": "Why this topic is important for UPSC — which papers, what kind of questions.",
          "sources": ["filename1.pdf", "filename2.jpg"]
        }
      ]
    },
    "economy": { "topics": [] },
    "history": { "topics": [] },
    "geography": { "topics": [] },
    "environment": { "topics": [] },
    "science": { "topics": [] },
    "ir": { "topics": [] },
    "ethics": { "topics": [] },
    "security": { "topics": [] },
    "misc": { "topics": [] }
  }
}

Rules:
- Only include subjects that have actual content from the files.

- keyPoints:
  * Extract EVERY important point.
  * Do NOT limit the number of bullet points.
  * One fact = one bullet point.
  * Preserve all schemes, reports, committees, constitutional articles, judgments, examples and keywords.
  * Never merge multiple facts into one bullet if information would be lost.

- importantFacts:
  * Include ALL numbers, percentages, rankings, reports, dates, organizations, constitutional articles and schemes.
  * Do not omit factual information.

- This is for UPSC preparation.
- Preserve maximum detail.
- Convert content into structured notes but do not summarize away information.
- If a paragraph contains 10 facts, retain all 10 facts.
- Longer answers are preferred over shorter answers.

- Remove duplicate information when merging from multiple sources.
- topic titles should be specific and informative.
Extracted content:
${combined}`;

  const API_KEY = "AQ.Ab8RN6KoHnC07mgj_QVUC4Zx4RqdoQ6V98rSPVPf_X8E96JaeA";

const response = await fetch(
  `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: prompt
            }
          ]
        }
      ],
     generationConfig: {
  temperature: 0.1,
  maxOutputTokens: 16384
}
    })
  }
);
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`API error ${response.status}: ${err}`);
  }

 const data = await response.json();

const rawText =
  data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";

  // Strip potential markdown fences
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch(e) {
    // Try extracting JSON from response
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error('Could not parse JSON from response');
  }
}

// ── Merge into state ──────────────────────────────────────────
function mergeIntoState(organized) {
  const subjects = organized.subjects || {};

  Object.entries(subjects).forEach(([subjectKey, subjectData]) => {
    if (!SUBJECTS[subjectKey]) return;
    const topics = subjectData.topics || [];
    if (!topics.length) return;

    if (!state.organized[subjectKey]) {
      state.organized[subjectKey] = {
        label: SUBJECTS[subjectKey].label,
        icon:  SUBJECTS[subjectKey].icon,
        topics: {}
      };
    }

    topics.forEach(topic => {
      if (!topic.title) return;
      const topicKey = slugify(topic.title);

      if (state.organized[subjectKey].topics[topicKey]) {
        // Merge — append new points, avoid duplicates
        const existing = state.organized[subjectKey].topics[topicKey];
        const newPoints = (topic.keyPoints || []).filter(p =>
          !existing.keyPoints.some(ep => similarText(ep, p))
        );
        const newFacts = (topic.importantFacts || []).filter(f =>
          !existing.importantFacts.some(ef => similarText(ef, f))
        );
        existing.keyPoints.push(...newPoints);
        existing.importantFacts.push(...newFacts);
        existing.sources = [...new Set([...existing.sources, ...(topic.sources || [])])];
        if (!existing.intro && topic.intro) existing.intro = topic.intro;
        if (!existing.upscRelevance && topic.upscRelevance) existing.upscRelevance = topic.upscRelevance;
      } else {
        state.organized[subjectKey].topics[topicKey] = {
          title:          topic.title || 'Untitled Topic',
          intro:          topic.intro || '',
          keyPoints:      topic.keyPoints || [],
          importantFacts: topic.importantFacts || [],
          upscRelevance:  topic.upscRelevance || '',
          sources:        topic.sources || [],
        };
      }
    });
  });
}

// ── Render Dashboard ──────────────────────────────────────────
function showDashboard() {
  progressWrap.style.display = 'none';
  queuePanel.style.display   = 'none';
  uploadSection.style.display = 'block';
  dashboard.style.display    = 'block';
  headerStats.style.display  = 'flex';

  updateHeaderStats();
  renderSubjectFilter();
  renderContent();
  bindDashboardEvents();

  state.queue = [];
  processBtn.disabled = false;
  showToast('Content organized successfully!', 'success');
}

function updateHeaderStats() {
  const subjects = Object.keys(state.organized).length;
  const topics   = Object.values(state.organized).reduce((a, s) => a + Object.keys(s.topics).length, 0);
  $('statFiles').textContent    = state.queue.length || '—';
  $('statSubjects').textContent = subjects;
  $('statTopics').textContent   = topics;
}

function renderSubjectFilter() {
  const pills = [{ key: 'all', label: 'All Subjects', icon: '◈' }];
  Object.entries(state.organized).forEach(([k, s]) => {
    pills.push({ key: k, label: s.label, icon: s.icon });
  });

  subjectFilter.innerHTML = pills.map(p => `
    <button class="subject-pill ${p.key === state.activeFilter ? 'active' : ''}"
            data-subject="${p.key}"
            onclick="setFilter('${p.key}')">
      ${p.icon} ${p.label}
    </button>
  `).join('');
}

function renderContent(searchTerm = '') {
  contentArea.innerHTML = '';
  let rendered = 0;

  const subjectsToShow = state.activeFilter === 'all'
    ? Object.keys(state.organized)
    : [state.activeFilter];

  subjectsToShow.forEach(subjectKey => {
    const subject = state.organized[subjectKey];
    if (!subject) return;

    const topicEntries = Object.entries(subject.topics);

    // Filter topics by search
    const filteredTopics = searchTerm
      ? topicEntries.filter(([, t]) => topicMatchesSearch(t, searchTerm))
      : topicEntries;

    if (!filteredTopics.length) return;

    rendered++;
    const block = buildSubjectBlock(subjectKey, subject, filteredTopics, searchTerm);
    contentArea.appendChild(block);
  });

  if (!rendered) {
    emptyState.style.display = 'block';
  } else {
    emptyState.style.display = 'none';
  }
}

function buildSubjectBlock(subjectKey, subject, topicEntries, searchTerm) {
  const block = document.createElement('div');
  block.className = 'subject-block expanded';
  block.setAttribute('data-subject', subjectKey);
  block.id = `subject-${subjectKey}`;

  block.innerHTML = `
    <div class="subject-header" onclick="toggleSubject('${subjectKey}')">
      <div class="subject-badge">${subject.icon}</div>
      <div class="subject-name">${escHtml(subject.label)}</div>
      <div class="subject-meta">
        <span class="topic-count">${topicEntries.length} topic${topicEntries.length !== 1 ? 's' : ''}</span>
        <span class="subject-chevron">▾</span>
      </div>
    </div>
    <div class="topics-container" id="topics-${subjectKey}">
      ${topicEntries.map(([key, topic]) => buildTopicCard(key, topic, subjectKey, searchTerm)).join('')}
    </div>
  `;
  return block;
}

function buildTopicCard(topicKey, topic, subjectKey, searchTerm) {
  const hl = txt => searchTerm ? highlightText(escHtml(txt), searchTerm) : escHtml(txt);
  const hlRaw = txt => searchTerm ? highlightText(txt, searchTerm) : txt;

  const sourceTags = topic.sources.length
    ? topic.sources.map(s => `<span class="source-tag">${escHtml(s)}</span>`).join('')
    : '';

  const introSection = topic.intro ? `
    <div class="note-section">
      <span class="note-section-label intro">Introduction</span>
      <p class="note-intro">${hl(topic.intro)}</p>
    </div>` : '';

  const pointsSection = topic.keyPoints.length ? `
    <div class="note-section">
      <span class="note-section-label points">Key Points</span>
      <ul class="note-points">
        ${topic.keyPoints.map(p => `<li>${hl(p)}</li>`).join('')}
      </ul>
    </div>` : '';

  const dataSection = topic.importantFacts.length ? `
    <div class="note-section">
      <span class="note-section-label data">Important Facts & Data</span>
      <div class="note-data">
        ${topic.importantFacts.map(f => `
          <div class="data-item">
            <span class="data-bullet">◆</span>
            <span class="data-text">${hl(f)}</span>
          </div>`).join('')}
      </div>
    </div>` : '';

  const upscSection = topic.upscRelevance ? `
    <div class="note-section">
      <span class="note-section-label upsc">UPSC Relevance</span>
      <p class="upsc-relevance">${hl(topic.upscRelevance)}</p>
    </div>` : '';

  return `
    <div class="topic-card" id="topic-${subjectKey}-${topicKey}">
      <div class="topic-card-header" onclick="toggleTopic('${subjectKey}', '${topicKey}')">
        <div class="topic-title-wrap">
          <div class="topic-title">${hl(topic.title)}</div>
          ${sourceTags ? `<div class="topic-source-tags">${sourceTags}</div>` : ''}
        </div>
        <span class="topic-chevron">▾</span>
      </div>
      <div class="note-content">
        ${introSection}
        ${pointsSection}
        ${dataSection}
        ${upscSection}
      </div>
    </div>
  `;
}

// ── Collapsible Logic ─────────────────────────────────────────
window.toggleSubject = (key) => {
  const block = $(`subject-${key}`);
  if (block) block.classList.toggle('expanded');
};

window.toggleTopic = (subjectKey, topicKey) => {
  const card = $(`topic-${subjectKey}-${topicKey}`);
  if (card) card.classList.toggle('expanded');
};

// ── Filter & Search ────────────────────────────────────────────
window.setFilter = (key) => {
  state.activeFilter = key;
  // Update pills
  document.querySelectorAll('.subject-pill').forEach(p => {
    p.classList.toggle('active', p.dataset.subject === key);
  });
  renderContent(state.searchTerm);
};

function bindDashboardEvents() {
  topicSearch.addEventListener('input', () => {
    state.searchTerm = topicSearch.value.trim().toLowerCase();
    searchClear.style.display = state.searchTerm ? 'block' : 'none';
    renderContent(state.searchTerm);
  });

  searchClear.addEventListener('click', () => {
    topicSearch.value = '';
    state.searchTerm = '';
    searchClear.style.display = 'none';
    renderContent('');
  });

  $('expandAllBtn')?.addEventListener('click', () => {
    document.querySelectorAll('.subject-block').forEach(b => b.classList.add('expanded'));
    document.querySelectorAll('.topic-card').forEach(c => c.classList.add('expanded'));
  });

  $('collapseAllBtn')?.addEventListener('click', () => {
    document.querySelectorAll('.topic-card').forEach(c => c.classList.remove('expanded'));
    document.querySelectorAll('.subject-block').forEach(b => b.classList.remove('expanded'));
  });

  $('exportBtn')?.addEventListener('click', exportNotes);
}

// ── Export ────────────────────────────────────────────────────
function exportNotes() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  let y = 15;

  doc.setFontSize(18);
  doc.text("UPSC Organized Notes", 10, y);
  y += 10;

  doc.setFontSize(10);
  doc.text(
    `Generated: ${new Date().toLocaleDateString('en-IN', { dateStyle: 'long' })}`,
    10,
    y
  );
  y += 10;

  Object.entries(state.organized).forEach(([, subject]) => {
    if (y > 260) {
      doc.addPage();
      y = 15;
    }

    doc.setFontSize(14);
    doc.text(`${subject.icon} ${subject.label}`, 10, y);
    y += 8;

    Object.values(subject.topics).forEach(topic => {
      if (y > 250) {
        doc.addPage();
        y = 15;
      }

      doc.setFontSize(12);
      doc.text(topic.title, 10, y);
      y += 6;

      doc.setFontSize(10);

      if (topic.intro) {
        const lines = doc.splitTextToSize(
          `Introduction: ${topic.intro}`,
          180
        );
        doc.text(lines, 10, y);
        y += lines.length * 5;
      }

      topic.keyPoints.forEach(point => {
        const lines = doc.splitTextToSize(`• ${point}`, 180);
        doc.text(lines, 12, y);
        y += lines.length * 5;
      });

      topic.importantFacts.forEach(fact => {
        const lines = doc.splitTextToSize(`Fact: ${fact}`, 180);
        doc.text(lines, 12, y);
        y += lines.length * 5;
      });

      if (topic.upscRelevance) {
        const lines = doc.splitTextToSize(
          `UPSC Relevance: ${topic.upscRelevance}`,
          180
        );
        doc.text(lines, 10, y);
        y += lines.length * 5;
      }

      y += 5;
    });

    y += 5;
  });

  doc.save("UPSC_Organized_Notes.pdf");
  showToast("PDF exported successfully!", "success");
}

// ── Helpers ───────────────────────────────────────────────────
function setProgress(pct, label, sub) {
  progressFill.style.width = pct + '%';
  progressLabel.textContent = label;
  progressSub.textContent = sub;
}

function resetToUpload() {
  progressWrap.style.display = 'none';
  uploadSection.style.display = 'block';
  processBtn.disabled = false;
  renderQueue();
}

function showToast(msg, type = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast ${type} show`;
  setTimeout(() => t.classList.remove('show'), 3500);
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function similarText(a, b) {
  if (!a || !b) return false;
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  if (na === nb) return true;
  // Check if either contains 70%+ of the other (rough duplicate check)
  const shorter = na.length < nb.length ? na : nb;
  const longer  = na.length < nb.length ? nb : na;
  return longer.includes(shorter.substring(0, Math.floor(shorter.length * 0.7)));
}

function topicMatchesSearch(topic, term) {
  const fields = [
    topic.title,
    topic.intro,
    ...topic.keyPoints,
    ...topic.importantFacts,
    topic.upscRelevance,
  ].join(' ').toLowerCase();
  return fields.includes(term);
}

function highlightText(html, term) {
  if (!term) return html;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.replace(new RegExp(`(${escaped})`, 'gi'), '<mark class="highlight">$1</mark>');
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }