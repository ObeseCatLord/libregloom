// The camp's Save and Load dialogs (host only). Save: choose what goes into the file and download it. Load: pick files,
// see what each would change field by field, choose which characters and fields to take, and apply it as one change.
// Nothing here is uploaded anywhere; the files are the user's own and are never committed.
import type { CampaignRules } from '../campaign/data';
import type { CampaignAction, CampaignState, GmCampaignField, GmField } from '../campaign/state';
import { buildExport, importAction, planImport, readExport, tryAction, type ExportFile, type Imported, type ImportPick } from './exchange';
import { btn, h } from './dom';

export interface FilesIO {
  state(): CampaignState;
  rules: CampaignRules;
  /** Sends the one command that applies a load. */
  apply(action: CampaignAction): void;
}

export function download(file: ExportFile) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(file.bytes)], { type: file.type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function dialog(title: string, ...kids: (Node | null)[]) {
  const dlg = h('dialog', { class: 'camp-dialog files-dialog', 'aria-label': title });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(h('div', { class: 'files' }, h('div', { class: 'files-head' }, h('h2', {}, title), h('span', { class: 'pa-spacer' }), btn('Close', close, 'btn small', { 'data-testid': 'files-close' })), ...kids.filter((k): k is Node => !!k)));
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, close };
}

export function openSaveDialog(f: FilesIO) {
  const state = f.state();
  const chars = state.members.map(m => ({ m, box: h('input', { type: 'checkbox', checked: !m.retired, 'data-char': m.id, 'aria-label': m.name }) }));
  const camp = h('input', { type: 'checkbox', checked: true, 'data-testid': 'save-campaign', 'aria-label': 'The campaign' });
  const zip = h('input', { type: 'checkbox', checked: false, 'data-testid': 'save-zip', 'aria-label': 'Zip of JSON files' });
  const note = h('p', { class: 'muted', 'data-testid': 'save-name' });
  const picked = () => chars.filter(c => c.box.checked).map(c => c.m.id);
  const plan = () => { const ids = picked(); const one = !camp.checked && ids.length === 1; const only = camp.checked && !ids.length; return { ids, auto: one || only }; };
  const sync = () => {
    const { ids, auto } = plan();
    zip.disabled = !auto; if (!auto) zip.checked = true;
    note.textContent = !ids.length && !camp.checked ? 'Choose something to save.' : `${zip.checked ? 'A zip of JSON files' : 'One JSON file'}: ${camp.checked ? 'the campaign' : ''}${camp.checked && ids.length ? ' and ' : ''}${ids.length ? `${ids.length} character${ids.length === 1 ? '' : 's'}` : ''}.`;
  };
  for (const el of [camp, zip, ...chars.map(c => c.box)]) el.addEventListener('change', sync);
  const err = h('p', { class: 'err', role: 'alert' });
  const { close } = dialog('Save the party', h('p', { class: 'muted' }, 'Saves what you choose to a file on this computer. Edit it by hand if you like, and load it back with Load.'),
    h('label', { class: 'check' }, camp, ' The campaign (prosperity, reputation, scenarios, notes, and every character)'),
    h('div', { class: 'files-chars' }, ...chars.map(c => h('label', { class: 'check' }, c.box, ` ${c.m.name}`, h('span', { class: 'muted' }, ` · ${f.rules.className(c.m.classId)} ${c.m.level}${c.m.retired ? ' · retired' : ''}`)))),
    h('label', { class: 'check' }, zip, ' Zip of JSON files (campaign.json, characters/…)'), note, err,
    h('div', { class: 'row' }, btn('Save', () => {
      try { download(buildExport(f.state(), { characters: picked(), campaign: camp.checked, zip: zip.checked || !plan().auto })); close(); } catch (e) { err.textContent = (e as Error).message; }
    }, 'btn primary', { 'data-testid': 'save-go' })));
  sync();
}

export function openLoadDialog(f: FilesIO) {
  const out = h('div', { class: 'files-out', 'data-testid': 'load-out' });
  const input = h('input', { type: 'file', multiple: true, accept: '.json,.zip,application/json,application/zip', 'data-testid': 'load-file', 'aria-label': 'Files to load' });
  const { close } = dialog('Load a party file', h('p', { class: 'muted' }, 'Choose a campaign or character file (JSON), or a zip of them. You will see what would change before anything does.'), input, out);
  input.addEventListener('change', async () => {
    out.replaceChildren();
    try {
      const files = await Promise.all(Array.from(input.files ?? []).map(async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
      if (!files.length) return;
      preview(readExport(files, f.rules));
    } catch (error) { out.replaceChildren(h('p', { class: 'err', role: 'alert', 'data-testid': 'load-error' }, (error as Error).message)); }
  });

  function preview(imported: Imported) {
    const state = f.state();
    const plan = planImport(state, imported, f.rules);
    const pick: ImportPick = { characters: {}, campaign: [] };
    const summary = h('p', { class: 'files-summary', 'data-testid': 'load-summary', role: 'status' });
    const apply = btn('Apply the chosen changes', () => { const a = importAction(f.state(), imported, pick); if (a) { f.apply(a); close(); } }, 'btn primary', { 'data-testid': 'load-apply', disabled: true });
    const update = () => {
      const action = importAction(state, imported, pick);
      const count = Object.values(pick.characters).reduce((n, v) => n + (v === 'new' ? 1 : v.length), 0) + pick.campaign.length;
      const problem = action ? tryAction(state, action, f.rules) : null;
      summary.className = `files-summary${problem ? ' err' : ''}`;
      summary.textContent = problem ? `This would be refused: ${problem}` : action ? `${count} change${count === 1 ? '' : 's'} chosen.` : 'Nothing chosen yet.';
      apply.disabled = !action || Boolean(problem);
    };
    const fieldRow = (label: string, from: string, to: string, detail: string[], checked: boolean, on: (v: boolean) => void, testid: string) => {
      const box = h('input', { type: 'checkbox', checked, 'aria-label': label, 'data-testid': testid, onchange: () => { on(box.checked); update(); } });
      return h('li', { class: 'diff-row' }, h('label', { class: 'check' }, box, h('b', {}, ` ${label}`), h('span', { class: 'diff-change' }, ` ${from} → ${to}`)),
        detail.length ? h('ul', { class: 'diff-detail' }, ...detail.slice(0, 12).map(d => h('li', {}, d)), detail.length > 12 ? h('li', { class: 'muted' }, `… and ${detail.length - 12} more`) : null) : null);
    };
    const groups: Node[] = [];
    if (imported.campaign) {
      const sel = new Set<GmCampaignField>();
      const set = () => { pick.campaign = [...sel]; };
      groups.push(h('section', { class: 'diff-group', 'data-testid': 'load-campaign' }, h('h3', {}, 'The campaign'),
        plan.campaign.length ? h('ul', { class: 'diff-list' }, ...plan.campaign.map(c => fieldRow(c.label, c.from, c.to, c.detail, false, v => { if (v) sel.add(c.field as GmCampaignField); else sel.delete(c.field as GmCampaignField); set(); }, `pick-campaign-${c.field}`)))
          : h('p', { class: 'muted' }, 'Same as the camp.'),
        plan.campaign.length ? h('div', { class: 'row' }, btn('Take all', () => { group(true); }, 'btn tiny'), btn('None', () => { group(false); }, 'btn tiny')) : null));
      const group = (on: boolean) => { sel.clear(); if (on) plan.campaign.forEach(c => sel.add(c.field as GmCampaignField)); set(); out.querySelectorAll<HTMLInputElement>('[data-testid^="pick-campaign-"]').forEach(b => { b.checked = on; }); update(); };
    }
    for (const c of plan.characters) {
      const head = h('h3', {}, c.name, h('span', { class: 'muted' }, ` · ${f.rules.className(c.classId)} ${c.member.level}`),
        h('span', { class: `tag ${c.kind === 'new' ? 'good' : c.kind === 'blocked' ? 'warn' : ''}` }, c.kind === 'new' ? 'new' : c.kind === 'blocked' ? 'cannot load' : c.changes.length ? `${c.changes.length} difference${c.changes.length === 1 ? '' : 's'}` : 'same'));
      let body: Node;
      if (c.kind === 'blocked') body = h('p', { class: 'err' }, c.blocked);
      else if (c.kind === 'new') {
        const box = h('input', { type: 'checkbox', 'aria-label': `Bring in ${c.name}`, 'data-testid': `pick-new-${c.id}`, onchange: () => { if (box.checked) pick.characters[c.id] = 'new'; else delete pick.characters[c.id]; update(); } });
        body = h('label', { class: 'check' }, box, ` Bring ${c.name} into the campaign, on the bench (level ${c.member.level}, ${c.member.items.length} items, ${c.member.ownedCards.length} cards)`);
      } else if (!c.changes.length) body = h('p', { class: 'muted' }, 'The file agrees with the camp.');
      else {
        const sel = new Set<GmField>();
        const set = () => { if (sel.size) pick.characters[c.id] = [...sel]; else delete pick.characters[c.id]; };
        const root = h('div', {});
        const all = (on: boolean) => { sel.clear(); if (on) c.changes.forEach(x => sel.add(x.field as GmField)); set(); root.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(b => { b.checked = on; }); update(); };
        root.append(h('ul', { class: 'diff-list' }, ...c.changes.map(x => fieldRow(x.label, x.from, x.to, x.detail, false, v => { if (v) sel.add(x.field as GmField); else sel.delete(x.field as GmField); set(); }, `pick-${c.id}-${x.field}`))),
          h('div', { class: 'row' }, btn('Take all', () => all(true), 'btn tiny', { 'data-testid': `all-${c.id}` }), btn('None', () => all(false), 'btn tiny')));
        body = root;
      }
      groups.push(h('section', { class: 'diff-group', data: { char: c.id } }, head, body));
    }
    out.replaceChildren(
      ...(imported.problems.length ? [h('div', { class: 'err', role: 'alert', 'data-testid': 'load-problems' }, h('b', {}, 'Refused: '), h('ul', {}, ...imported.problems.map(p => h('li', {}, p))))] : []),
      h('p', { class: 'muted' }, `Read ${imported.sources.join(', ')}. Nothing has changed yet; tick what to take.`),
      ...groups, summary, h('div', { class: 'row' }, apply)) ;
    update();
  }
}
