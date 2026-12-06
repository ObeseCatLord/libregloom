import { apply, replay, seats, viewFor, type Action, type Command, type Journal, type Seat, type View } from './session';
import { localLinks, type Connect, type Link } from './link';
import { remoteLinks } from './remote-link';

type GuestPacket = { type: 'join'; token: string; instance: string } | { type: 'command'; id: string; revision: number; action: Action };
type HostPacket =
  | { type: 'snapshot'; view: View; seat: Seat; ack?: string; error?: string }
  | { type: 'superseded' };
const changed = (view: View | null, message?: string) => ({ view, message });
type Render = (state: ReturnType<typeof changed>) => void;

export function roomCode(online = false) {
  return Array.from({ length: online ? 4 : 3 }, () => crypto.randomUUID()).join('.');
}

export function startHost(hostCode: string, render: Render, encounter: boolean | Pick<Journal, 'mode' | 'fixture'> = false,
  onHostIdentity?: (identity: string) => void) {
  const [room, , , password] = hostCode.split('.');
  const key = `libregloom-session:${room}`;
  let stop = () => {};
  let submit: ((action: Action) => void) | undefined;
  let release = () => {};
  let closed = false;
  void navigator.locks.request(key, { ifAvailable: true }, async lock => {
    if (closed) return;
    if (!lock) throw Error('This table is already hosted in another tab.');
    const raw = localStorage.getItem(key);
    let journal: Journal = raw ? JSON.parse(raw) : {
      seed: crypto.getRandomValues(new Uint32Array(1))[0], commands: [],
      ...(encounter === true ? { mode: 'encounter' } : encounter || {}),
    };
    localStorage.setItem(key, JSON.stringify(journal));
    const history = replay(journal);
    const guests = new Map<Seat, Link>();
    const owners = new Map<Seat, string>();
    const retired = new Set<string>();
    function supersede(link: Link) {
      link.send({ type: 'superseded' } satisfies HostPacket);
      // Allow the terminal notice to arrive before closing the channel.
      setTimeout(() => link.close(), 1000);
    }
    const publish = (seat: Seat, ack?: string, error?: string) => {
      const view = viewFor(history, seat);
      if (seat === 0) render(changed(view, error));
      else guests.get(seat)?.send({ type: 'snapshot', view, seat, ack, error } satisfies HostPacket);
    };
    function accept(command: Command) {
      if (journal.commands.some(entry => entry.seat === command.seat && entry.id === command.id)) {
        publish(command.seat, command.id);
        return;
      }
      try {
        if (typeof command.id !== 'string' || !Number.isSafeInteger(command.revision)) throw Error('Invalid command.');
        const next = apply(history, command);
        const updated = { ...journal, commands: [...journal.commands, command] };
        localStorage.setItem(key, JSON.stringify(updated));
        journal = updated;
        history.push(next);
      } catch (error) {
        publish(command.seat, command.id, error instanceof Error ? error.message : 'Command failed.');
        return;
      }
      for (const seat of seats) publish(seat, seat === command.seat ? command.id : undefined);
    }
    submit = action => accept({ id: crypto.randomUUID(), seat: 0, revision: history.length - 1, action });
    const connect: Connect = link => {
      let seat: Seat | undefined;
      return {
        receive(packet) {
          const input = packet as GuestPacket;
          if (input?.type === 'join' && seat === undefined) {
            seat = ([1, 2] as const).find(candidate => input.token === invitation(hostCode, candidate));
            if (seat === undefined || typeof input.instance !== 'string') { link.close(); return; }
            if (retired.has(input.instance)) { supersede(link); return; }
            const previous = guests.get(seat);
            const owner = owners.get(seat);
            owners.set(seat, input.instance);
            guests.set(seat, link);
            if (owner !== undefined && owner !== input.instance) {
              retired.add(owner);
              if (previous) supersede(previous);
            } else {
              previous?.close();
            }
            publish(seat);
          } else if (seat !== undefined && guests.get(seat) === link) {
            if (input?.type === 'join') publish(seat);
            if (input?.type === 'command') accept({ id: input.id, revision: input.revision, action: input.action, seat });
          }
        },
        closed() { if (seat !== undefined && guests.get(seat) === link) guests.delete(seat); },
      };
    };
    stop = password ? remoteLinks({
      room, password, onHostIdentity, onError: message => publish(0, undefined, message),
    }, connect) : localLinks(room, true, connect);
    publish(0);
    await new Promise<void>(resolve => { release = resolve; });
  }).catch(error => render(changed(null, error.message)));
  return {
    submit(action: Action) { submit?.(action); },
    close() { closed = true; stop(); release(); submit = undefined; },
  };
}

export function invitation(hostCode: string, seat: 1 | 2, hostIdentity?: string) {
  const [room, ...tokens] = hostCode.split(".");
  const token = `${room}.${seat}.${tokens[seat - 1]}`;
  return tokens[2] && hostIdentity ? `${token}.${tokens[2]}.${hostIdentity}` : token;
}

export function joinGuest(invite: string, render: Render) {
  const [room, seatText, secret, password, hostId, ...extra] = invite.split('.');
  const seat = Number(seatText);
  const uuid = /^[\da-f-]{36}$/i;
  if (!uuid.test(room) || !uuid.test(secret) || (seat !== 1 && seat !== 2) || extra.length
    || (password !== undefined && (!uuid.test(password) || !hostId || !/^[\w-]+$/.test(hostId)))) {
    throw Error('Invalid seat invitation.');
  }
  const token = [room, seatText, secret].join('.');
  const instance = crypto.randomUUID();
  let active: Link | undefined;
  let view: View | null = null;
  let pending: GuestPacket | undefined;
  let joinRetry: ReturnType<typeof setInterval> | undefined;
  const connect: Connect = link => {
    active = link;
    const requestSeat = () => link.send({ type: 'join', token, instance } satisfies GuestPacket);
    requestSeat();
    clearInterval(joinRetry);
    joinRetry = setInterval(requestSeat, 900);
    return {
      receive(packet) {
        const next = packet as HostPacket;
        if (next?.type === 'superseded') {
          active = undefined;
          view = null;
          pending = undefined;
          clearInterval(joinRetry);
          stop();
          render(changed(null, 'This seat was opened in another tab.'));
          return;
        }
        if (next?.type !== 'snapshot' || next.seat !== seat) return;
        clearInterval(joinRetry);
        const reconnect = view === null;
        view = next.view;
        if (pending?.type === 'command' && next.ack === pending.id) pending = undefined;
        if (reconnect && pending) link.send(pending);
        render(changed(view, next.error));
      },
      closed() {
        if (active !== link) return;
        clearInterval(joinRetry);
        view = null;
        active = undefined;
        render(changed(null, 'Reconnecting…'));
      },
    };
  };
  const stop = password && hostId
    ? remoteLinks({ room, password, hostId, onError: message => render(changed(view, message)) }, connect)
    : localLinks(room, false, connect);
  return {
    submit(action: Action) {
      if (!view || pending) return;
      pending = { type: 'command', id: crypto.randomUUID(), revision: view.revision, action };
      active?.send(pending);
    },
    close() { clearInterval(joinRetry); stop(); },
  };
}
