// The guest's view of the host's game files arriving: a small chip, shown only while something is on its way (or has gone wrong).
import './assets.css';
import { bytesText } from './format';
import { transferStatus } from './status';

export function mountTransferChip(parent: HTMLElement = document.body): () => void {
  const title = Object.assign(document.createElement('div'), { className: 'gf-title' });
  const bar = document.createElement('div'); bar.className = 'bar';
  const fill = document.createElement('span'); bar.append(fill);
  const sub = Object.assign(document.createElement('div'), { className: 'gf-sub' });
  const chip = document.createElement('aside');
  chip.className = 'gf-chip'; chip.hidden = true; chip.setAttribute('role', 'status'); chip.dataset.testid = 'transfer-chip';
  chip.append(title, bar, sub);
  parent.append(chip);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const paint = () => {
    const s = transferStatus.get();
    clearTimeout(hideTimer);
    chip.classList.toggle('err', s.state === 'failed');
    chip.dataset.state = s.state;
    if (s.state === 'receiving') {
      chip.hidden = false; bar.hidden = false;
      const pct = s.bytesTotal ? Math.round(100 * s.bytesDone / s.bytesTotal) : 0;
      title.textContent = s.paused ? 'Waiting for the host to carry on…' : `Receiving the host's game files ${pct}%`;
      fill.style.width = `${pct}%`;
      sub.textContent = `${s.label} · ${bytesText(s.bytesDone)} of ${bytesText(s.bytesTotal)}. They are kept in this browser for next time.`;
    } else if (s.state === 'failed') {
      chip.hidden = false; bar.hidden = true;
      title.textContent = "The host's game files did not arrive";
      sub.textContent = s.note || 'Ask the host to check their game files.';
    } else if (s.state === 'done' && s.bytesTotal > 0) {
      chip.hidden = false; bar.hidden = false; fill.style.width = '100%';
      title.textContent = "Got the host's game files";
      sub.textContent = 'Kept in this browser for next time.';
      hideTimer = setTimeout(() => { chip.hidden = true; }, 4000);
    } else chip.hidden = true;
  };
  const off = transferStatus.subscribe(paint);
  paint();
  return () => { off(); chip.remove(); };
}
