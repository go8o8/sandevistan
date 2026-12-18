// Builds the parameter panel from PARAMS / GROUPS (text from i18n.js).
import { t, paramText, groupText, optionText, applyOrder } from './i18n.js';
import { DEV } from './params.js';

// actions: { groupId: [ {type:'button', key, onClick} | {type:'info', id, text}
//                      | {type:'file', key, accept, onFile(file), onReset(), nameId} ] }
// key = i18n text key of the label; its tooltip is key + 'Tip'.

// Groups with flat: true are drawn as plain rows into flatRoot (the always-visible part of the panel).
export function buildPanel(root, defs, groups, P, onChange, actions, flatRoot) {
  // deployed site: developer-only settings and buttons are left out
  defs = defs.filter((d) => DEV || !d.dev);
  actions = Object.fromEntries(Object.entries(actions).map(([g, list]) => [g, list.filter((a) => DEV || !a.dev)]));
  const setters = {};
  const wasOpen = [...root.querySelectorAll('details.grp')].map((d) => d.open);
  root.innerHTML = '';
  let gi = 0;
  for (const g of groups) {
    if (g.flat) {
      flatRoot.innerHTML = '';
      flatRoot.dataset.ocont = g.id;
      for (const d of defs.filter((d) => d.g === g.id)) flatRoot.appendChild(row(d));
      continue;
    }
    if (!defs.some((d) => d.g === g.id) && !(actions[g.id] || []).length) continue;   // nothing left to show
    const det = document.createElement('details');
    det.className = 'grp';
    det.dataset.oid = 'g:' + g.id;
    det.dataset.ocont = 'grp:' + g.id;
    det.open = wasOpen.length ? !!wasOpen[gi] : !!g.open;
    gi++;
    const gt = groupText(g.id);
    const sum = document.createElement('summary');
    sum.textContent = gt.title;
    sum.dataset.edit = `g:${g.id}:title|g:${g.id}:desc`;
    det.appendChild(sum);
    if (gt.desc) {
      const p = document.createElement('p');
      p.className = 'desc';
      p.textContent = gt.desc;
      det.appendChild(p);
    }
    for (const d of defs.filter((d) => d.g === g.id)) det.appendChild(row(d));
    for (const a of actions[g.id] || []) {
      const el = actionEl(a), prev = a.after && det.querySelector(`[data-oid="p:${a.after}"]`);
      if (prev) prev.after(el); else det.appendChild(el);   // after: put it right under that setting
    }
    root.appendChild(det);
  }
  root.dataset.ocont = 'groups';
  applyOrder(root);
  if (flatRoot) applyOrder(flatRoot);
  return setters;

  function row(d) {
    const r = document.createElement('label');
    r.className = 'row';
    r.dataset.oid = 'p:' + d.k;
    r.dataset.edit = `p:${d.k}:label|p:${d.k}:tip`;
    const pt = paramText(d.k);
    if (pt.tip) r.title = pt.tip;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = pt.label;
    r.appendChild(name);

    if (d.type === 'bool') {
      r.classList.add('bool');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = !!P[d.k];
      c.onchange = () => { P[d.k] = c.checked; onChange(d.k); };
      setters[d.k] = (v) => { c.checked = !!v; };
      r.appendChild(c);
      return r;
    }
    if (d.type === 'select') {
      const s = document.createElement('select');
      for (const v of d.options.filter((o) => DEV || !(d.devOptions || []).includes(o))) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = optionText(d.k, v);
        s.appendChild(o);
      }
      s.value = P[d.k];
      s.onchange = () => { P[d.k] = s.value; onChange(d.k); };
      setters[d.k] = (v) => { s.value = v; };
      r.appendChild(s);
      return r;
    }
    const wrap = document.createElement('div');
    wrap.className = 'ctl';
    const step = d.step ?? (d.type === 'int' ? 1 : 0.01);
    const rng = document.createElement('input');
    rng.type = 'range';
    rng.min = d.min; rng.max = d.max; rng.step = step; rng.value = P[d.k];
    const num = document.createElement('input');
    num.type = 'number';
    num.min = d.min; num.max = d.max; num.step = step; num.value = P[d.k];
    const set = (v, notify = true) => {
      v = Number(v);
      if (Number.isNaN(v)) return;
      if (d.type === 'int') v = Math.round(v);
      v = Math.min(d.max, Math.max(d.min, v));
      P[d.k] = v;
      rng.value = v;
      num.value = v;
      if (notify) onChange(d.k);
    };
    rng.oninput = () => set(rng.value);
    num.onchange = () => set(num.value);
    setters[d.k] = (v) => set(v, false);
    wrap.append(rng, num);
    r.appendChild(wrap);
    return r;
  }

  function actionEl(a) {
    const div = document.createElement('div');
    div.className = 'act';
    div.dataset.oid = 'a:' + (a.key || a.id);
    const tipKey = a.key + 'Tip';
    if (a.type === 'button') {
      const b = document.createElement('button');
      b.textContent = t(a.key);
      b.title = t(tipKey);
      b.dataset.edit = `t:${a.key}|t:${tipKey}`;
      if (a.id) b.id = a.id;
      b.onclick = (e) => { e.preventDefault(); a.onClick(); };
      div.appendChild(b);
    } else if (a.type === 'info') {
      const s = document.createElement('span');
      s.className = 'info';
      s.id = a.id;
      s.textContent = a.text || '';
      div.appendChild(s);
    } else if (a.type === 'file') {
      const lab = document.createElement('label');
      lab.className = 'filebtn';
      lab.textContent = t(a.key);
      lab.title = t(tipKey);
      lab.dataset.edit = `t:${a.key}|t:${tipKey}`;
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = a.accept || 'audio/*';
      inp.onchange = () => { if (inp.files[0]) a.onFile(inp.files[0]); inp.value = ''; };
      lab.appendChild(inp);
      const reset = document.createElement('button');
      reset.className = 'ghost';
      reset.textContent = t('soundReset');
      reset.title = t('soundResetTip');
      reset.dataset.edit = 't:soundReset|t:soundResetTip';
      reset.onclick = (e) => { e.preventDefault(); a.onReset(); };
      const nm = document.createElement('span');
      nm.className = 'fname';
      nm.id = a.nameId;
      div.append(lab, reset, nm);
    }
    return div;
  }
}
