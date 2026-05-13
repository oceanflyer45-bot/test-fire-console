/* Fire Dispatch CAD — frontend */
(() => {
  const socket = io();
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------- state ----------
  let calls = [];
  let units = [];
  let closed = [];
  let settings = {};
  let natures = [];

  // ---------- tabs ----------
  $$('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      $$('.tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      const id = t.dataset.tab;
      $$('.tab-panel').forEach((p) => p.classList.remove('active'));
      $('#tab-' + id).classList.add('active');
      if (id === 'natures') loadNatures();
      if (id === 'settings') hydrateSettings();
    });
  });

  // ---------- clock ----------
  function tickClock() {
    const d = new Date();
    const p = (n) => n.toString().padStart(2, '0');
    $('#clock').textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  setInterval(tickClock, 1000);
  tickClock();

  // ---------- socket ----------
  socket.on('connect', () => $('#status-led').classList.add('ok'));
  socket.on('disconnect', () => $('#status-led').classList.remove('ok'));
  socket.on('state', (s) => {
    calls = s.calls || [];
    units = s.units || [];
    settings = s.settings || {};
    renderDashboard();
    renderUnitsTable();
    hydrateAutoToggle();
  });
  socket.on('history', (h) => {
    closed = h.closed || [];
    renderHistory();
  });
  socket.on('call:new', (c) => {
    toast({
      title: c.nature_name,
      sub: `Call ${c.call_number} — ${c.category} — P${c.priority}`,
      code: c.nature_code,
      priority: c.priority,
    });
    beep(c.priority);
  });

  // ---------- dashboard ----------
  function renderDashboard() {
    const cl = $('#calls-list');
    if (!calls.length) {
      cl.innerHTML = `<div class="muted" style="padding:24px; text-align:center;">No active calls. Calls will appear here automatically.</div>`;
    } else {
      cl.innerHTML = calls.map(renderCall).join('');
      $$('#calls-list .call').forEach((el) => {
        el.addEventListener('click', () => openCallDetails(Number(el.dataset.id)));
      });
    }

    const grid = $('#units-grid');
    grid.innerHTML = units.map(renderUnitTile).join('');
    $$('#units-grid .unit-tile').forEach((el) => {
      el.addEventListener('click', () => openUnitMenu(Number(el.dataset.id)));
    });

    $('#stat-active').textContent = calls.length;
    $('#stat-units-avail').textContent = units.filter((u) => u.status === 'AVAILABLE').length;
    $('#stat-units-busy').textContent  = units.filter((u) => ['DISPATCHED','ENROUTE','ONSCENE'].includes(u.status)).length;
  }

  function renderCall(c) {
    const unitsHtml = (c.units || []).map((u) => `<span class="unit-chip ${chipCls(u.type)}">${esc(u.callsign)}</span>`).join('');
    return `
      <div class="call p${c.priority}" data-id="${c.id}">
        <div class="num">${esc(c.call_number)}</div>
        <div>
          <div class="nature">
            <span class="nature-code">${esc(c.nature_code)}</span>
            ${esc(c.nature_name)}
          </div>
          <div class="meta">
            <b>${esc(c.location || '')}</b>
            ${c.caller ? ' • ' + esc(c.caller) : ''}
            ${c.notes ? ' • ' + esc(c.notes) : ''}
          </div>
          <div class="units-line">
            ${unitsHtml || '<span class="muted">No units assigned</span>'}
          </div>
        </div>
        <div style="text-align:right;">
          <span class="status-pill status-${c.status}">${c.status}</span>
          <div class="muted" style="margin-top:4px; font-size:11px;">${fmtTime(c.created_at)}</div>
        </div>
      </div>
    `;
  }
  function chipCls(type) {
    if (type === 'MEDIC' || type === 'RESCUE') return 'medic';
    return 'fire';
  }

  function renderUnitTile(u) {
    return `
      <div class="unit-tile ${u.status}" data-id="${u.id}">
        <div class="callsign">${esc(u.callsign)}</div>
        <div class="type">${esc(u.type)}</div>
        <span class="st">${esc(u.status)}</span>
        ${u.active_call_number ? `<div class="call-link">${esc(u.active_call_number)}</div>` : ''}
      </div>`;
  }

  // ---------- call details modal ----------
  function openCallDetails(id) {
    const c = calls.find((x) => x.id === id);
    if (!c) return;
    const assignedIds = new Set((c.units || []).map((u) => u.id));
    const avail = units.filter((u) => u.status === 'AVAILABLE' || (assignedIds.has(u.id) && u.active_call_id !== id));
    const body = `
      <div style="margin-bottom: 12px;">
        <div style="display:flex; gap: 8px; align-items: center; margin-bottom: 8px;">
          <span class="nature-code">${esc(c.nature_code)}</span>
          <span class="cat-pill cat-${c.category}">${c.category}</span>
          <span class="pri-pill pri-${c.priority}">P${c.priority}</span>
          <span class="status-pill status-${c.status}">${c.status}</span>
        </div>
        <div style="font-size: 16px; font-weight: 700; margin-bottom: 4px;">${esc(c.nature_name)}</div>
        <div class="muted">Call ${esc(c.call_number)} • Opened ${fmtTime(c.created_at)}</div>
      </div>
      <div class="field">
        <label>Location</label>
        <div>${esc(c.location || '')}</div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Caller</label>
          <div>${esc(c.caller || '—')}</div>
        </div>
        <div class="field">
          <label>Notes</label>
          <div>${esc(c.notes || '—')}</div>
        </div>
      </div>
      <div class="field">
        <label>Assigned Units</label>
        <div id="assigned-units" style="display:flex; gap:6px; flex-wrap:wrap;">
          ${(c.units || []).map((u) => `
            <span class="unit-chip ${chipCls(u.type)}">
              ${esc(u.callsign)}
              <button class="icon-btn" data-unassign="${u.id}" style="font-size:14px; margin-left:4px;">&times;</button>
            </span>`).join('') || '<span class="muted">None</span>'}
        </div>
      </div>
      <div class="field">
        <label>Assign Available Unit</label>
        <select id="assign-select">
          <option value="">— Pick a unit —</option>
          ${units.filter((u) => u.status === 'AVAILABLE').map((u) =>
            `<option value="${u.id}">${esc(u.callsign)} (${esc(u.type)})</option>`
          ).join('')}
        </select>
      </div>
      <div class="row-actions">
        <button class="btn primary" id="btn-assign-now">Assign</button>
        <button class="btn danger" id="btn-close-call">Close Call</button>
      </div>
    `;
    openModal(`Call ${c.call_number}`, body);
    $('#btn-close-call').addEventListener('click', async () => {
      await api(`/calls/${id}/close`, { method: 'POST' });
      closeModal();
    });
    $('#btn-assign-now').addEventListener('click', async () => {
      const uid = $('#assign-select').value;
      if (!uid) return;
      await api(`/calls/${id}/assign`, { method: 'POST', body: { unit_id: Number(uid) } });
      closeModal();
    });
    $$('#assigned-units [data-unassign]').forEach((b) => {
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api(`/calls/${id}/unassign`, { method: 'POST', body: { unit_id: Number(b.dataset.unassign) } });
        closeModal();
      });
    });
  }

  // ---------- unit menu ----------
  function openUnitMenu(id) {
    const u = units.find((x) => x.id === id);
    if (!u) return;
    const statuses = ['AVAILABLE','ENROUTE','ONSCENE','OOS'];
    const body = `
      <div style="margin-bottom: 12px;">
        <div style="font-size: 18px; font-weight: 800;">${esc(u.callsign)}</div>
        <div class="muted">${esc(u.type)} ${u.active_call_number ? '• ' + esc(u.active_call_number) : ''}</div>
      </div>
      <div class="field">
        <label>Set Status</label>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${statuses.map((s) => `<button class="btn ${s === u.status ? 'primary' : ''}" data-status="${s}">${s}</button>`).join('')}
        </div>
      </div>
    `;
    openModal('Unit ' + u.callsign, body);
    $$('#modal-body [data-status]').forEach((b) => {
      b.addEventListener('click', async () => {
        await api(`/units/${id}`, { method: 'PUT', body: { status: b.dataset.status } });
        closeModal();
      });
    });
  }

  // ---------- natures ----------
  async function loadNatures() {
    natures = await api('/natures');
    renderNaturesTable();
  }
  function renderNaturesTable() {
    const search = ($('#nature-search').value || '').toLowerCase();
    const cat = $('#nature-filter-cat').value;
    const tbody = $('#natures-table tbody');
    const rows = natures.filter((n) => {
      if (cat && n.category !== cat) return false;
      if (search && !(n.code.toLowerCase().includes(search) || n.name.toLowerCase().includes(search))) return false;
      return true;
    });
    tbody.innerHTML = rows.map((n) => `
      <tr>
        <td class="code-cell">${esc(n.code)}</td>
        <td>${esc(n.name)}</td>
        <td><span class="cat-pill cat-${n.category}">${n.category}</span></td>
        <td><span class="pri-pill pri-${n.priority}">P${n.priority}</span></td>
        <td>${n.units_req}</td>
        <td>${n.active ? 'Yes' : 'No'}</td>
        <td class="actions">
          <button class="btn sm" data-edit="${esc(n.code)}">Edit</button>
          <button class="btn sm danger" data-delete="${esc(n.code)}">Delete</button>
        </td>
      </tr>
    `).join('');
    $$('#natures-table [data-edit]').forEach((b) =>
      b.addEventListener('click', () => openNatureForm(natures.find((x) => x.code === b.dataset.edit)))
    );
    $$('#natures-table [data-delete]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm(`Delete nature ${b.dataset.delete}?`)) return;
        await api('/natures/' + encodeURIComponent(b.dataset.delete), { method: 'DELETE' });
        loadNatures();
      })
    );
  }
  $('#nature-search').addEventListener('input', renderNaturesTable);
  $('#nature-filter-cat').addEventListener('change', renderNaturesTable);
  $('#btn-add-nature').addEventListener('click', () => openNatureForm(null));

  function openNatureForm(n) {
    const isEdit = !!n;
    const body = `
      <div class="field">
        <label>Code</label>
        <input id="f-code" value="${isEdit ? esc(n.code) : ''}" ${isEdit ? 'disabled' : ''} placeholder="FIRE-XXX" />
      </div>
      <div class="field">
        <label>Name</label>
        <input id="f-name" value="${isEdit ? esc(n.name) : ''}" placeholder="Descriptive name" />
      </div>
      <div class="field-row">
        <div class="field">
          <label>Category</label>
          <select id="f-cat">
            <option value="FIRE" ${isEdit && n.category==='FIRE' ? 'selected' : ''}>FIRE</option>
            <option value="EMS"  ${isEdit && n.category==='EMS'  ? 'selected' : ''}>EMS</option>
            <option value="LEO"  ${isEdit && n.category==='LEO'  ? 'selected' : ''}>LEO</option>
          </select>
        </div>
        <div class="field">
          <label>Priority (1 highest – 4 lowest)</label>
          <select id="f-pri">
            ${[1,2,3,4].map((p) => `<option value="${p}" ${isEdit && n.priority===p ? 'selected' : ''}>P${p}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Units to dispatch</label>
          <input id="f-units" type="number" min="1" value="${isEdit ? n.units_req : 1}" />
        </div>
        <div class="field">
          <label>Active</label>
          <select id="f-active">
            <option value="1" ${(!isEdit || n.active) ? 'selected' : ''}>Yes</option>
            <option value="0" ${isEdit && !n.active ? 'selected' : ''}>No</option>
          </select>
        </div>
      </div>
      <div class="row-actions">
        <button class="btn primary" id="f-save">${isEdit ? 'Save Changes' : 'Create Nature'}</button>
        <button class="btn" id="f-cancel">Cancel</button>
      </div>
    `;
    openModal(isEdit ? 'Edit Nature' : 'Add Nature', body);
    $('#f-cancel').addEventListener('click', closeModal);
    $('#f-save').addEventListener('click', async () => {
      const payload = {
        code: $('#f-code').value.trim().toUpperCase(),
        name: $('#f-name').value.trim(),
        category: $('#f-cat').value,
        priority: Number($('#f-pri').value),
        units_req: Number($('#f-units').value),
        active: $('#f-active').value === '1' ? 1 : 0,
      };
      if (!payload.code || !payload.name) return alert('Code and name are required.');
      try {
        if (isEdit) {
          delete payload.code;
          await api('/natures/' + encodeURIComponent(n.code), { method: 'PUT', body: payload });
        } else {
          await api('/natures', { method: 'POST', body: payload });
        }
        closeModal();
        loadNatures();
      } catch (e) {
        alert('Error: ' + e.message);
      }
    });
  }

  // ---------- units table ----------
  function renderUnitsTable() {
    const tbody = $('#units-table tbody');
    tbody.innerHTML = units.map((u) => `
      <tr>
        <td class="code-cell">${esc(u.callsign)}</td>
        <td>${esc(u.type)}</td>
        <td><span class="status-pill status-${u.status === 'AVAILABLE' ? 'ONSCENE' : 'DISPATCHED'}" style="background:transparent; border:1px solid var(--line);">${u.status}</span></td>
        <td>${u.active_call_number ? esc(u.active_call_number) : '—'}</td>
        <td class="actions">
          <button class="btn sm" data-unit-edit="${u.id}">Edit</button>
          <button class="btn sm danger" data-unit-delete="${u.id}">Delete</button>
        </td>
      </tr>
    `).join('');
    $$('#units-table [data-unit-edit]').forEach((b) =>
      b.addEventListener('click', () => openUnitForm(units.find((x) => x.id === Number(b.dataset.unitEdit))))
    );
    $$('#units-table [data-unit-delete]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Delete unit?')) return;
        await api('/units/' + b.dataset.unitDelete, { method: 'DELETE' });
      })
    );
  }
  $('#btn-add-unit').addEventListener('click', () => openUnitForm(null));

  function openUnitForm(u) {
    const isEdit = !!u;
    const types = ['ENGINE','LADDER','RESCUE','MEDIC','BATTALION','HAZMAT','BRUSH','OTHER'];
    const body = `
      <div class="field">
        <label>Callsign</label>
        <input id="u-callsign" value="${isEdit ? esc(u.callsign) : ''}" placeholder="E-4" />
      </div>
      <div class="field">
        <label>Type</label>
        <select id="u-type">
          ${types.map((t) => `<option value="${t}" ${isEdit && u.type===t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </div>
      <div class="row-actions">
        <button class="btn primary" id="u-save">${isEdit ? 'Save' : 'Create'}</button>
        <button class="btn" id="u-cancel">Cancel</button>
      </div>
    `;
    openModal(isEdit ? 'Edit Unit' : 'Add Unit', body);
    $('#u-cancel').addEventListener('click', closeModal);
    $('#u-save').addEventListener('click', async () => {
      const payload = { callsign: $('#u-callsign').value.trim(), type: $('#u-type').value };
      if (!payload.callsign) return alert('Callsign required.');
      try {
        if (isEdit) await api('/units/' + u.id, { method: 'PUT', body: payload });
        else        await api('/units', { method: 'POST', body: payload });
        closeModal();
      } catch (e) { alert('Error: ' + e.message); }
    });
  }

  // ---------- history ----------
  function renderHistory() {
    const tbody = $('#history-table tbody');
    if (!closed.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted" style="padding:24px; text-align:center;">No closed calls yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = closed.map((c) => `
      <tr>
        <td class="code-cell">${esc(c.call_number)}</td>
        <td><span class="nature-code">${esc(c.nature_code)}</span> ${esc(c.nature_name)}</td>
        <td>${esc(c.location || '')}</td>
        <td>${(c.units || []).map((u) => `<span class="unit-chip ${chipCls(u.type)}">${esc(u.callsign)}</span>`).join(' ') || '—'}</td>
        <td>${fmtTime(c.created_at)}</td>
        <td>${fmtTime(c.closed_at)}</td>
      </tr>
    `).join('');
  }

  // ---------- settings ----------
  function hydrateSettings() {
    $('#set-auto-enabled').value = settings.auto_generate_enabled || '1';
    $('#set-auto-min').value     = settings.auto_generate_min_seconds || '60';
    $('#set-auto-max').value     = settings.auto_generate_max_seconds || '240';
    $('#set-auto-assign').value  = settings.auto_assign_enabled || '1';
    $('#set-auto-clear').value   = settings.auto_clear_seconds || '900';
    $('#api-base').textContent   = location.origin;
  }
  function hydrateAutoToggle() {
    $('#toggle-auto').checked = settings.auto_generate_enabled === '1';
  }
  $('#toggle-auto').addEventListener('change', async (e) => {
    await api('/settings', {
      method: 'PUT',
      body: { auto_generate_enabled: e.target.checked ? '1' : '0' },
    });
  });
  $('#btn-save-settings').addEventListener('click', async () => {
    const min = Math.max(5, Number($('#set-auto-min').value) || 60);
    let max = Math.max(min, Number($('#set-auto-max').value) || 240);
    if (max < min) max = min;
    await api('/settings', {
      method: 'PUT',
      body: {
        auto_generate_enabled: $('#set-auto-enabled').value,
        auto_generate_min_seconds: String(min),
        auto_generate_max_seconds: String(max),
        auto_assign_enabled: $('#set-auto-assign').value,
        auto_clear_seconds: String(Math.max(0, Number($('#set-auto-clear').value) || 0)),
      },
    });
    const el = $('#settings-saved');
    el.textContent = 'Saved.';
    setTimeout(() => (el.textContent = ''), 2000);
  });

  $('#btn-generate').addEventListener('click', async () => {
    await api('/calls/generate', { method: 'POST' });
  });

  // ---------- modal helpers ----------
  function openModal(title, html) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    $('#modal').classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); }
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target === $('#modal')) closeModal(); });

  // ---------- toast + beep ----------
  function toast({ title, sub, code, priority }) {
    const el = document.createElement('div');
    el.className = `toast p${priority}`;
    el.innerHTML = `
      <div class="t-title">${esc(title)}</div>
      <div class="t-sub"><span class="t-code">${esc(code || '')}</span> ${esc(sub || '')}</div>
    `;
    $('#toast-stack').appendChild(el);
    setTimeout(() => el.remove(), 8000);
  }

  let audioCtx = null;
  function beep(priority = 2) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const ctx = audioCtx;
      const beeps = priority === 1 ? 3 : priority === 2 ? 2 : 1;
      const freq  = priority === 1 ? 1200 : priority === 2 ? 900 : 700;
      let t = ctx.currentTime;
      for (let i = 0; i < beeps; i++) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.2);
        t += 0.24;
      }
    } catch { /* ignore */ }
  }

  // ---------- utils ----------
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso.replace(' ', 'T') + 'Z');
    if (isNaN(d.getTime())) return iso;
    const p = (n) => n.toString().padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  async function api(path, opts = {}) {
    const r = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    if (r.headers.get('content-type')?.includes('application/json')) return r.json();
    return null;
  }
})();
