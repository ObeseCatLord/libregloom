// A local reference. Reading it never pauses the table or changes the journal.
const lessons = [
  ['Find your hero', 'Open Party to check your hero and hand. Select a figure on the board to inspect its health, shield and conditions. Top view helps you see the hexes.'],
  ['Plan a round', 'Choose two cards and lead with one to set your initiative. Once everyone is ready, follow the initiative row from left to right.'],
  ['Play your cards', 'On your turn, use the top of one card and the bottom of the other, in either order. You can use a basic Attack 2 or Move 2 instead.'],
  ['Move and attack', 'Drag your figure along the desired path, then confirm. Jump crosses obstacles but still needs a legal landing hex. For attacks, select a highlighted target and check the modifier draw in Log.'],
  ['Coordinate the table', 'Press Ping, then select a tile, item or figure. Ctrl-click is a shortcut. Escape cancels a pending ping. The red frame warns the host that GM editing is enabled.'],
  ['Collect treasure', 'End your turn on a chest or use a loot action. Open Treasure to review collected rewards. Return to camp after the scenario to see campaign changes.'],
];
const guide = document.querySelector<HTMLDialogElement>('#guide')!;
const title = guide.querySelector('h2')!;
const copy = guide.querySelector('p')!;
const back = guide.querySelector<HTMLButtonElement>('#guide-back')!;
const next = guide.querySelector<HTMLButtonElement>('#guide-next')!;
let page = 0;
function read(index: number) {
  page = index;
  title.textContent = `${page + 1}/${lessons.length} · ${lessons[page][0]}`;
  copy.textContent = lessons[page][1];
  back.hidden = page === 0;
  next.textContent = page === lessons.length - 1 ? 'Done' : 'Next';
}
document.querySelector('#tutorial')!.addEventListener('click', () => { read(0); guide.showModal(); });
back.onclick = () => read(page - 1);
next.onclick = () => page === lessons.length - 1 ? guide.close() : read(page + 1);

const loot = document.querySelector<HTMLDetailsElement>('#found-loot')!;
let previous = '';
export function showTreasure(heroes: { name: string; rewards?: string[] }[]) {
  const lines = heroes.flatMap(h => (h.rewards ?? []).map(r => h.name + ' · ' + r));
  const key = JSON.stringify(lines);
  if (key === previous) return;
  previous = key;
  loot.hidden = !lines.length;
  loot.open = !!lines.length;
  loot.querySelector('div')!.replaceChildren(...lines.map(line => {
    const p = document.createElement('p'); p.textContent = line; return p;
  }));
}
