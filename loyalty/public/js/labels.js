import { $, $$, api, esc } from './app.js';

const id = location.pathname.split('/').filter(Boolean).pop();
const SAVE = 'loy-labels-v1';
const FINE = [['labelW', 'Label width'], ['labelH', 'Label height'], ['pitchX', 'Across, label + gap'], ['pitchY', 'Down, label + gap'], ['left', 'Left margin'], ['top', 'Top margin'], ['qr', 'QR size'], ['pad', 'Inside padding'], ['cols', 'Columns'], ['rows', 'Rows']];
let saved = {};
try { saved = JSON.parse(localStorage.getItem(SAVE) || '{}'); } catch { /* fresh */ }
const CAL = '/api/admin/labels/calibration';
const srv = await api(CAL).catch(() => null);
const fromSrv = srv?.calibration && srv.calibration.preset ? srv.calibration : null;
if (fromSrv) saved = fromSrv;
const st = { preset: saved.preset || 'a4-4x10', fine: saved.fine || {}, dx: saved.dx || 0, dy: saved.dy || 0, startRow: 1, startCol: 1, from: 1, to: null, test: false, guides: false, page: 1 };
let info = null, timer = null, calTimer = null;
const calState = (t, bad = false) => { const el = $('#calState'); if (el) { el.textContent = t; el.style.color = bad ? 'var(--bad, #b91c1c)' : ''; } };
async function pushCal() {
  try { await api(CAL, { preset: st.preset, fine: st.fine, dx: st.dx, dy: st.dy }, { method: 'PUT' }); calState('Saved for every label file, also the PDF buttons on the admin pages.'); }
  catch (e) { calState(`Not saved on the server: ${e.message}. Files from this page still use it.`, true); }
}
if (!srv) calState('Could not read the saved calibration from the server. This page uses its own copy.', true);
else if (!fromSrv && (saved.preset || saved.dx || saved.dy || Object.keys(saved.fine || {}).length)) pushCal();

function params(extra = {}) {
  const p = new URLSearchParams({ preset: st.preset, startRow: st.startRow, startCol: st.startCol, from: st.from, dx: st.dx, dy: st.dy, test: st.test ? 1 : 0, guides: st.guides ? 1 : 0, page: st.page });
  if (st.to) p.set('to', st.to);
  for (const [k, v] of Object.entries(st.fine[st.preset] || {})) if (v !== '' && v != null) p.set(k, v);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p;
}
function remember() {
  try { localStorage.setItem(SAVE, JSON.stringify({ preset: st.preset, fine: st.fine, dx: st.dx, dy: st.dy })); } catch { /* private window */ }
  calState('Saving…'); clearTimeout(calTimer); calTimer = setTimeout(pushCal, 700);
}

async function load() {
  try {
    info = await api(`/api/admin/batches/${id}/labels?${params()}`);
    $('#err').textContent = info.onlyHere ? 'Do not print these for real yet. The codes open only on this computer, because no web address is set. Set it in %APP%: Control, Loyalty, Web address.' : '';
    $('#err').hidden = !info.onlyHere;
    paint();
  } catch (e) {
    $('#err').textContent = e.message; $('#err').hidden = false;
    $('#paper').classList.add('stale');
  }
}
const soon = () => { clearTimeout(timer); timer = setTimeout(load, 180); };

function paint() {
  const L = info.layout, b = info.batch;
  const job = info.job;
  document.title = job ? `Labels · label job ${job.id} · %APP% Loyalty` : `Labels · batch ${b.id} · %APP% Loyalty`;
  $('#title').innerHTML = job ? `<b>Label job ${job.id}</b><span>${job.items.map((it) => `${esc(it.product)} × ${it.qty}`).join(' · ')} · ${b.qty.toLocaleString('en-IN')} labels</span>` : `<b>${esc(b.product)}</b><span>Batch ${b.id}${b.batchNo ? ` · ${esc(b.batchNo)}` : ''} · ${b.qty.toLocaleString('en-IN')} codes</span>`;
  if (!$('#preset').options.length) $('#preset').innerHTML = Object.entries(info.presets).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('');
  $('#preset').value = L.preset;
  $('#presetHint').textContent = `${L.cols * L.rows} labels a page · ${L.labelW} × ${L.labelH} mm · QR ${L.qr} mm`;
  // Start grid: a little copy of the sheet.
  const g = $('#startGrid');
  g.style.gridTemplateColumns = `repeat(${L.cols}, 1fr)`;
  g.style.aspectRatio = `${L.cols * L.pitchX} / ${L.rows * L.pitchY}`;
  const startIdx = (st.startRow - 1) * L.cols + (st.startCol - 1);
  g.innerHTML = Array.from({ length: L.cols * L.rows }, (_, i) => `<button role="gridcell" data-i="${i}" class="${i < startIdx ? 'used' : i === startIdx ? 'start' : ''}" aria-label="Row ${Math.floor(i / L.cols) + 1}, column ${(i % L.cols) + 1}"></button>`).join('');
  $('#startText').textContent = startIdx ? `Starts at row ${st.startRow}, column ${st.startCol}: ${startIdx} label${startIdx > 1 ? 's' : ''} skipped.` : 'Starts at the top-left label.';
  $('#from').value = info.from; $('#from').max = b.qty;
  $('#to').value = info.to; $('#to').max = b.qty;
  const n = info.to - info.from + 1;
  $('#rangeText').textContent = `${n.toLocaleString('en-IN')} labels on ${info.pages} page${info.pages > 1 ? 's' : ''}${b.qty > info.maxPerFile ? `. Up to ${info.maxPerFile.toLocaleString('en-IN')} per file; do the rest as a second file.` : '.'}`;
  $('#test').checked = st.test; $('#guides').checked = st.guides || st.test; $('#guides').disabled = st.test;
  $('#nudgeOut').textContent = `${fmt(st.dx)}, ${fmt(st.dy)} mm`;
  // Fine sizes.
  const f = $('#fine');
  if (!f.dataset.preset || f.dataset.preset !== L.preset) {
    f.dataset.preset = L.preset;
    f.innerHTML = FINE.map(([k, l]) => `<label>${l}<input data-f="${k}" type="number" step="${k === 'cols' || k === 'rows' ? 1 : 0.1}" value="${L[k]}"></label>`).join('');
  }
  // Page.
  st.page = info.page;
  $('#pageText').textContent = `Page ${info.page} of ${info.pages}`;
  $('#prev').disabled = info.page <= 1; $('#next').disabled = info.page >= info.pages;
  const paper = $('#paper');
  paper.classList.remove('stale');
  paper.style.aspectRatio = `${L.paperW} / ${L.paperH}`;
  paper.classList.toggle('roll', L.paperW < 120);
  paper.innerHTML = info.svg;
  // Files.
  $('#dlPdf').href = `/admin/labels/${id}/file?${params({ fmt: 'pdf' })}`;
  $('#dlDocx').href = `/admin/labels/${id}/file?${params({ fmt: 'docx' })}`;
  $('#dlSvg').href = `/admin/labels/${id}/file?${params({ fmt: 'svg' })}`;
  $('#dlPrint').href = `/admin/labels/${id}/file?${params({ fmt: 'print' })}`;
  $('#dlPdf').textContent = st.test ? 'Download test PDF' : 'Download PDF';
}
const fmt = (v) => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10);

$('#preset').onchange = (e) => { st.preset = e.target.value; st.startRow = 1; st.startCol = 1; st.page = 1; remember(); load(); };
$('#startGrid').onclick = (e) => {
  const b = e.target.closest('button'); if (!b || !info) return;
  const i = +b.dataset.i, cols = info.layout.cols;
  st.startRow = Math.floor(i / cols) + 1; st.startCol = (i % cols) + 1; st.page = 1; load();
};
$('#from').onchange = (e) => { st.from = Math.max(1, +e.target.value || 1); st.page = 1; load(); };
$('#to').onchange = (e) => { st.to = Math.max(1, +e.target.value || 1); st.page = 1; load(); };
$('#test').onchange = (e) => { st.test = e.target.checked; load(); };
$('#guides').onchange = (e) => { st.guides = e.target.checked; load(); };
$$('[data-n]').forEach((b) => (b.onclick = () => { const [k, v] = b.dataset.n.split(':'); st[k] = Math.max(-10, Math.min(10, Math.round((st[k] + +v) * 10) / 10)); remember(); soon(); }));
$('#nudgeReset').onclick = () => { st.dx = 0; st.dy = 0; remember(); load(); };
$('#fine').oninput = (e) => { const k = e.target.dataset.f; if (!k) return; (st.fine[st.preset] ||= {})[k] = e.target.value; remember(); soon(); };
$('#prev').onclick = () => { st.page--; load(); };
$('#next').onclick = () => { st.page++; load(); };
document.addEventListener('keydown', (e) => { if (e.target.closest('input,select')) return; if (e.key === 'ArrowLeft' && !$('#prev').disabled) $('#prev').click(); if (e.key === 'ArrowRight' && !$('#next').disabled) $('#next').click(); });
load();
