import '../style.css';
import './zoo.css';
import { allZoo, savedFixtures } from './zoo';

// Carry ?labels= (chips, pips, compact) through to the table links.
const labels = new URLSearchParams(location.search).get('labels');
const suffix = labels ? `&labels=${encodeURIComponent(labels)}` : '';
const groups = new Map<string, { href: string; title: string; look: string }[]>();
for (const f of allZoo()) {
  const href = `./?fixture=${f.id === 'salt-vault' ? 'salt-vault' : `zoo/${f.id}`}${suffix}`;
  groups.set(f.category, [...(groups.get(f.category) ?? []), { href, title: f.title, look: f.look }]);
}
const saved = savedFixtures();
if (saved.length) groups.set('Saved in this browser', saved.map(name => ({ href: `./?fixture=local/${name}${suffix}`, title: name, look: '' })));
const root = document.querySelector('#zoo-groups')!;
for (const [category, items] of groups) {
  const section = document.createElement('section');
  section.className = 'zoo-group';
  const heading = document.createElement('h2');
  heading.textContent = category;
  const list = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = item.href;
    a.textContent = item.title;
    li.append(a);
    if (item.look) { const p = document.createElement('p'); p.textContent = item.look; li.append(p); }
    list.append(li);
  }
  section.append(heading, list);
  root.append(section);
}
