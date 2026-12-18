// Edit mode (development only). Click any setting, group or button in the panel to change its
// name and tooltip (for the language shown) or move it up / down. Changes are kept as a draft in
// this browser until "Save to file" writes layout.json (through server.py); the page reads
// layout.json at start, so the edits stay even after this editor is removed.
//
// To remove the editor for deployment: delete this file and the `setupEditor` import / call in main.js.
// Keep layout.json: it holds the edited names, tooltips and order.

import { getLang, baseText, editText, isEdited, setEditText, setOrder, layoutData, dropDraft, hasDraft, clearLayout } from './i18n.js';

const UI = {
  ko: {
    edit: '편집', editTip: '이름, 설명, 순서를 고치는 편집 모드 (배포 전에 없앨 기능)',
    title: '편집 모드', pick: '패널에서 고칠 항목을 클릭하세요.',
    name: '이름', desc: '설명 (마우스를 올리면 나오는 글)', alt: '다른 상태의 이름', group: '그룹 제목', groupDesc: '그룹 설명',
    up: '▲ 위로', down: '▼ 아래로', reset: '원래대로', lang: '지금 고치는 언어: 한국어 (패널 위 언어를 바꾸면 영어를 고칩니다)',
    save: '파일로 저장', done: '편집 끝내기', resetAll: '모든 편집 지우기',
    saved: '저장됨: layout.json', savedLocal: '이 브라우저에만 임시 저장됨. 파일로 저장하려면 start.bat으로 서버를 다시 켜 주세요.',
    draft: '저장하지 않은 편집이 있습니다.', clean: '모든 편집이 파일에 저장되어 있습니다.',
    confirmReset: '모든 이름, 설명, 순서 편집을 지우고 원래대로 돌릴까요? (파일로 저장해야 파일에도 반영됩니다)',
    edited: '편집됨', original: '원래: ',
  },
  en: {
    edit: 'Edit', editTip: 'Edit mode for names, tooltips and order (to be removed before deployment)',
    title: 'Edit Mode', pick: 'Click an item in the panel to edit it.',
    name: 'Name', desc: 'Tooltip (shown on mouse-over)', alt: 'Name in the other state', group: 'Group title', groupDesc: 'Group description',
    up: '▲ Up', down: '▼ Down', reset: 'Restore', lang: 'Editing: English (switch the language at the top of the panel to edit Korean)',
    save: 'Save to File', done: 'Finish Editing', resetAll: 'Clear All Edits',
    saved: 'Saved: layout.json', savedLocal: 'Kept in this browser only. Restart the server with start.bat to save to a file.',
    draft: 'There are unsaved edits.', clean: 'All edits are saved to the file.',
    confirmReset: 'Clear every name, tooltip and order edit? (Save to file to apply it to the file too)',
    edited: 'edited', original: 'Original: ',
  },
};
const u = (k) => UI[getLang()][k];

let editing = false, selKey = null, rerender = () => {};
let box, btn;

export function setupEditor(opts) {
  rerender = opts.rerender;
  btn = document.createElement('button');
  btn.id = 'editToggle';
  btn.className = 'ghost';
  btn.onclick = (e) => { e.currentTarget.blur(); setEditing(!editing); };
  document.querySelector('#panel .panel-head .head-row').appendChild(btn);

  box = document.createElement('div');
  box.id = 'editBox';
  box.className = 'hidden';
  document.body.appendChild(box);

  // while editing, a click in the panel selects the item instead of using it
  document.addEventListener('click', (e) => {
    if (!editing) return;
    const panel = document.getElementById('panel');
    if (!panel.contains(e.target) || e.target.closest('.langSel, #editToggle')) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.target.closest('[data-edit]');
    if (el) { selKey = el.dataset.edit; mark(); drawBox(); }
  }, true);
  for (const sel of document.querySelectorAll('select.langSel')) sel.addEventListener('change', () => setTimeout(refresh, 0));
  label();
}

function label() {
  btn.textContent = '✎ ' + u('edit');
  btn.title = u('editTip');
  btn.classList.toggle('on', editing);
}

function setEditing(on) {
  editing = on;
  document.body.classList.toggle('editing', on);
  if (on) openAll();
  else { selKey = null; rerender(); }   // back to the normal panel (advanced settings open / closed as before)
  box.classList.toggle('hidden', !on);
  mark();
  drawBox();
  label();
}

// every group open, advanced settings shown, so everything can be clicked
function openAll() {
  document.getElementById('advanced').classList.remove('hidden');
  for (const d of document.querySelectorAll('#groups details.grp')) d.open = true;
}

function refresh() {
  label();
  if (!editing) return;
  openAll();
  mark();
  drawBox();
}

function selected() {
  if (!selKey) return null;
  return [...document.querySelectorAll('#panel [data-edit]')].find((el) => el.dataset.edit === selKey) || null;
}
function mark() {
  for (const el of document.querySelectorAll('.edit-sel')) el.classList.remove('edit-sel');
  const el = editing && selected();
  if (el) el.classList.add('edit-sel');
}

function fieldLabel(key, i, keys) {
  if (key.startsWith('g:')) return key.endsWith(':desc') ? u('groupDesc') : u('group');
  if (key.endsWith(':tip') || key.endsWith('Tip')) return u('desc');
  if (keys[0].startsWith('t:status')) return u('name') + ' ' + (i + 1);
  return i === 0 ? u('name') : u('alt');
}

function drawBox() {
  if (!editing) return;
  box.innerHTML = '';
  const h = document.createElement('div');
  h.className = 'eb-head';
  h.innerHTML = `<b>${u('title')}</b><span>${u('lang')}</span>`;
  box.appendChild(h);

  const el = selected();
  if (!el) {
    const p = document.createElement('p');
    p.className = 'eb-hint';
    p.textContent = u('pick');
    box.appendChild(p);
  } else {
    const keys = el.dataset.edit.split('|');
    keys.forEach((key, i) => {
      const wrap = document.createElement('label');
      wrap.className = 'eb-field';
      const cap = document.createElement('span');
      cap.textContent = fieldLabel(key, i, keys) + (isEdited(key) ? ` · ${u('edited')}` : '');
      const long = key.endsWith(':tip') || key.endsWith('Tip') || key.endsWith(':desc');
      const inp = document.createElement(long ? 'textarea' : 'input');
      if (long) inp.rows = 4;
      inp.value = editText(key);
      inp.placeholder = baseText(key);
      inp.oninput = () => {
        setEditText(key, inp.value);
        cap.textContent = fieldLabel(key, i, keys) + (isEdited(key) ? ` · ${u('edited')}` : '');
        rerender();
        refresh0();
      };
      const orig = document.createElement('small');
      orig.textContent = u('original') + baseText(key);
      const rs = document.createElement('button');
      rs.className = 'ghost';
      rs.textContent = u('reset');
      rs.onclick = () => { setEditText(key, null); rerender(); refresh(); };
      wrap.append(cap, inp, orig, rs);
      box.appendChild(wrap);
    });
    const mv = document.createElement('div');
    mv.className = 'eb-row';
    const up = document.createElement('button');
    up.textContent = u('up');
    up.onclick = () => move(-1);
    const dn = document.createElement('button');
    dn.textContent = u('down');
    dn.onclick = () => move(1);
    mv.append(up, dn);
    box.appendChild(mv);
  }

  const st = document.createElement('p');
  st.className = 'eb-status';
  st.id = 'ebStatus';
  st.textContent = hasDraft() ? u('draft') : u('clean');
  box.appendChild(st);
  const foot = document.createElement('div');
  foot.className = 'eb-row';
  const sv = document.createElement('button');
  sv.textContent = u('save');
  sv.onclick = save;
  const ra = document.createElement('button');
  ra.className = 'ghost';
  ra.textContent = u('resetAll');
  ra.onclick = () => {
    if (!window.confirm(u('confirmReset'))) return;
    clearLayout();
    window.location.reload();   // rebuild everything in the built-in order
  };
  const dn = document.createElement('button');
  dn.className = 'ghost';
  dn.textContent = u('done');
  dn.onclick = () => setEditing(false);
  foot.append(sv, ra, dn);
  box.appendChild(foot);
}

// after a text change: keep typing in the same field, only update marks and the status line
function refresh0() {
  openAll();
  mark();
  const s = document.getElementById('ebStatus');
  if (s) s.textContent = u('draft');
}

// Move the selected item (or the group / block it belongs to) one place up or down.
function move(dir) {
  const el = selected();
  if (!el) return;
  const item = el.closest('[data-oid]');
  const cont = item && item.parentElement;
  if (!cont || !cont.dataset.ocont) return;
  const items = [...cont.children].filter((c) => c.dataset.oid);
  const i = items.indexOf(item), j = i + dir;
  if (j < 0 || j >= items.length) return;
  if (dir < 0) cont.insertBefore(item, items[j]);
  else cont.insertBefore(item, items[j].nextSibling);
  setOrder(cont.dataset.ocont, [...cont.children].filter((c) => c.dataset.oid).map((c) => c.dataset.oid));
  const s = document.getElementById('ebStatus');
  if (s) s.textContent = u('draft');
  item.scrollIntoView({ block: 'nearest' });
}

async function save() {
  const s = document.getElementById('ebStatus');
  let ok = false;
  try {
    const r = await fetch('api/layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(layoutData()) });
    const j = r.ok ? await r.json() : null;
    ok = !!(j && j.ok);
  } catch (e) { /* no server endpoint */ }
  if (ok) dropDraft();
  if (s) s.textContent = ok ? u('saved') : u('savedLocal');
}
