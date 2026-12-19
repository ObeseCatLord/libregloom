// Who is in the room without a seat, and what the host can do about it. Anyone with the watch link joins as a spectator:
// they see the table and the camp and act on nothing. A spectator may ask for a seat; the host gives one (or lets asking
// take an open seat by itself). The same panel serves the camp and the table's seats drawer. It draws what the session
// says (src/play/net.ts) and sends the host's choices through `PeopleIO`; it owns no state.
import type { OpenSeat, PlayerInfo, SpectatorInfo } from '../play/net';
import { btn, h } from './dom';

export interface PeopleInfo { spectators: SpectatorInfo[]; openSeats: OpenSeat[]; autoSeat?: boolean; players?: PlayerInfo[] }
export interface PeopleIO {
  give(id: string, seat: number): void;
  unseat(seat: number): void;
  kick(who: { spectator: string } | { seat: number }): void;
  /** The link for watching, or null while it is not ready (an online table waits for its network identity) or the code predates spectators. */
  watchLink(): string | null;
  copy(text: string): void;
}

const seatLabel = (o: OpenSeat) => `Seat ${o.seat + 1}${o.name ? ` (${o.name}${o.away ? ', not answering' : ', left'}${o.holds ? ', holds characters' : ''})` : ' (open)'}`;

/** The host's panel: the watch link, who is watching (the host may seat or remove them), and who sits where (the host may remove them). */
export function peoplePanel(info: PeopleInfo, io: PeopleIO): HTMLElement {
  const link = io.watchLink();
  const connected = (info.players ?? []).filter(p => !p.host && p.connected);
  const rows = info.spectators.map(s => {
    const open = info.openSeats;
    const pick = h('select', { 'aria-label': `Seat for ${s.name}`, disabled: !open.length }, ...open.map(o => h('option', { value: String(o.seat) }, seatLabel(o))));
    return h('li', { class: 'person', data: { spectator: s.id } },
      h('b', {}, s.name), h('span', { class: 'tag' }, 'watching'), h('span', { class: 'pa-spacer' }),
      open.length ? pick : h('span', { class: 'muted' }, 'No seat is open'),
      btn('Give a seat', () => { if (pick.value) io.give(s.id, Number(pick.value)); }, 'btn tiny', { disabled: !open.length, 'data-testid': `give-${s.id}` }),
      btn('Remove', () => io.kick({ spectator: s.id }), 'btn tiny', { 'data-testid': `kick-${s.id}` }));
  });
  return h('section', { class: 'people', 'aria-label': 'Spectators', 'data-testid': 'people' },
    h('div', { class: 'people-head' }, h('h3', {}, `Watching (${info.spectators.length})`),
      link ? btn('Copy watch link', () => io.copy(link), 'btn tiny', { 'data-testid': 'watch-link' }) : h('span', { class: 'muted' }, 'The watch link appears when the table is on the network.')),
    rows.length ? h('ul', { class: 'people-list' }, ...rows) : h('p', { class: 'muted' }, 'Nobody is watching. Anyone with the watch link can look in, and sit in an open seat.'),
    connected.length ? h('div', { class: 'people-seated' }, h('span', { class: 'muted' }, 'At a seat: '),
      ...connected.flatMap(p => [btn(`${p.name}: make spectator`, () => io.unseat(p.seat), 'btn tiny', { title: `Takes ${p.name} out of seat ${p.seat + 1}; its characters stay until you move them.`, 'data-testid': `unseat-${p.seat}` }),
        btn('Remove', () => io.kick({ seat: p.seat }), 'btn tiny', { 'data-testid': `kick-seat-${p.seat}`, title: `Removes ${p.name} and closes their link.` })])) : null);
}

/** What a spectator sees: that they only watch, and the open seats they can sit in. */
export function watchBanner(state: { openSeats: OpenSeat[]; note?: string }, sit: (seat: number) => void): HTMLElement {
  return h('div', { class: 'watch-banner', role: 'status', 'data-testid': 'watch-banner' },
    h('b', {}, 'You are watching.'), h('span', { class: 'muted' }, state.note ?? (state.openSeats.length ? ' Sit in an open seat to play.' : ' Every seat is taken.')),
    h('span', { class: 'pa-spacer' }),
    ...state.openSeats.map(o => btn(`Sit in seat ${o.seat + 1}`, () => sit(o.seat), 'btn small primary', { 'data-testid': `sit-${o.seat}`, title: seatLabel(o) })));
}

/** A seated guest's way back to watching. */
export const leaveButton = (leave: () => void) => btn('Give up my seat', leave, 'btn tiny', { 'data-testid': 'leave-seat' });
