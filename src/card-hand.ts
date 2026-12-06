import { cards } from './encounter';

type Role = 'strike' | 'stride';
type Draft = Partial<Record<Role, number>>;
const roles: Role[] = ['strike', 'stride'];

export function drawHand(container: HTMLElement, available: number[], draft: Draft,
  onChange?: () => void, actions?: Partial<Record<Role, () => void>>) {
  container.replaceChildren();
  const choices: { button: HTMLButtonElement; id: number; role: Role }[] = [];
  function refresh() {
    for (const { button, id, role } of choices) {
      button.setAttribute('aria-pressed', String(draft[role] === id));
    }
    onChange?.();
  }
  for (const id of available) {
    const card = cards[id];
    const face = document.createElement('article');
    face.className = 'card-face';
    const heading = document.createElement('h3');
    heading.textContent = card.name;
    face.append(heading);
    for (const role of roles) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'card-half';
      const action = draft[role] === id ? actions?.[role] : undefined;
      button.setAttribute('aria-label', action ? `Preview ${card.name} ${role}` : `Use ${card.name} to ${role}`);
      button.disabled = !onChange && !action;
      const title = document.createElement('strong');
      title.textContent = role === 'strike' ? `Strike ${card.strike}` : `Stride ${card.stride}`;
      const detail = document.createElement('span');
      detail.textContent = role === 'strike' ? `Range 3 · Initiative ${card.initiative}` : card.strideText;
      button.append(title, detail);
      button.addEventListener('click', () => {
        if (action) { action(); return; }
        if (draft[role] === id) delete draft[role];
        else {
          const otherRole = role === 'strike' ? 'stride' : 'strike';
          if (draft[otherRole] === id) delete draft[otherRole];
          draft[role] = id;
        }
        refresh();
      });
      choices.push({ button, id, role });
      face.append(button);
    }
    container.append(face);
  }
  refresh();
}
