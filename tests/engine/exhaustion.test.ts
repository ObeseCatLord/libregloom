// When a character is exhausted: HP at 0 at once, or at the start of a round when they can neither play two cards
// nor rest (GH2E rulebook, exhaustion). Playing your last two cards is legal; the check is at the next card selection,
// never mid-turn. Made-up cards from the zoo fixtures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardId, table } from "./helpers";

type T = ReturnType<typeof table>;

/** Sets one character's hand and discard (by card key) and leaves the rest of the table as it is, in card selection. */
function setZones(t: T, hero: string, hand: string[], discard: string[]) {
  const s = structuredClone(t.state());
  const h = s.heroes.find(x => x.id === hero)!;
  h.hand = hand.map(k => cardId(t, k)); h.discard = discard.map(k => cardId(t, k)); h.lost = [];
  t.history.push({ ...s, parentRevision: t.history.length - 1 });
}

/** The others choose their first two cards (or rest, with fewer), as they would anywhere. */
function planOthers(t: T, except: string) {
  for (const h of t.state().heroes.filter(x => !x.exhausted && x.id !== except)) {
    const plan = h.hand.length >= 2 ? { cards: [h.hand[0], h.hand[1]] as [number, number], lead: h.hand[0] } : { rest: true as const };
    t.act({ type: "plan", plan, hero: h.id, own: true } as never, 0);
  }
}

test("playing the last two cards is legal; with one lost, exhaustion comes at the next selection, not mid-turn", () => {
  const t = table("exhaustion");
  t.act({ type: "claim-all" }, 0);
  setZones(t, "monk", ["stone-skin", "thorn-mantle"], []);
  setZones(t, "scribe", ["cinder-fan", "ink-bolt", "burning-sentence"], []);
  const [a, b] = [cardId(t, "stone-skin"), cardId(t, "thorn-mantle")];
  // Choose, and walk the round up to the monk's own turn: the two cards are committed and nothing exhausts yet.
  t.act({ type: "plan", plan: { cards: [a, b] as [number, number], lead: a }, hero: "monk", own: true } as never, 0);
  planOthers(t, "monk");
  for (let i = 0; i < 10; i++) {
    const e = t.state().order[t.state().turn];
    if (e?.kind === "hero" && e.id === "monk") break;
    t.act({ type: "end-turn" }, 0);
  }
  const during = t.state();
  assert.equal(during.round, 1);
  assert.equal(during.heroes.find(x => x.id === "monk")!.exhausted, false, "committed last cards do not exhaust mid-turn");
  t.act({ type: "end-turn", zones: { [a]: "lost", [b]: "discard" } } as never, 0);
  while (t.state().phase === "turns" && !t.state().result) {
    assert.equal(t.state().heroes.find(x => x.id === "monk")!.exhausted, false, "nor on anyone else's turn");
    t.act({ type: "end-turn" }, 0);
  }
  const s = t.state();
  assert.equal(s.round, 2);
  const monk = s.heroes.find(x => x.id === "monk")!;
  assert.deepEqual([monk.hand.length, monk.discard.length], [0, 1]);
  assert.equal(monk.exhausted, true, "at the next selection: no two cards, no rest");
  assert.match(s.event ?? "", /cannot play or rest and is exhausted/);
});

test("a character with fewer than two cards in hand but two in discard is not exhausted: they must long rest", () => {
  for (const hand of [[], ["stone-skin"]]) {
    const t = table("exhaustion");
    t.act({ type: "claim-all" }, 0);
    setZones(t, "monk", hand, ["thorn-mantle", "quiet-fist"]);
    t.act({ type: "gm", edit: { kind: "end-round" }, reason: "next selection" } as never, 0);
    const monk = t.state().heroes.find(x => x.id === "monk")!;
    assert.equal(monk.exhausted, false, `hand ${hand.length}, discard 2 can rest`);
    assert.throws(() => t.act({ type: "plan", plan: { cards: [cardId(t, "stone-skin"), cardId(t, "thorn-mantle")], lead: cardId(t, "stone-skin") }, hero: "monk", own: true } as never, 0));
    t.act({ type: "plan", plan: { rest: true }, hero: "monk", own: true } as never, 0);
    assert.deepEqual(t.state().heroes.find(x => x.id === "monk")!.plan, { rest: true });
  }
});

test("one card in hand and one in discard is exhausted at the start of the round", () => {
  const t = table("exhaustion");
  t.act({ type: "claim-all" }, 0);
  setZones(t, "monk", ["stone-skin"], ["thorn-mantle"]);
  t.act({ type: "gm", edit: { kind: "end-round" }, reason: "next selection" } as never, 0);
  assert.equal(t.state().heroes.find(x => x.id === "monk")!.exhausted, true);
});

test("a character at 0 HP is exhausted at once, with cards still in hand", () => {
  const t = table("exhaustion");
  t.act({ type: "claim-all" }, 0);
  t.act({ type: "gm", edit: { kind: "end-round" }, reason: "the first round is played" } as never, 0);
  for (const h of t.state().heroes.filter(x => !x.exhausted)) {
    t.act({ type: "plan", plan: { cards: [h.hand[0], h.hand[1]], lead: h.hand[0] }, hero: h.id, own: true } as never, 0);
  }
  const before = t.state().heroes.find(x => x.id === "rope")!;
  assert.ok(before.hand.length >= 2 && !before.exhausted);
  t.act({ type: "attack", attacker: "hound-1", target: "rope", value: 9 } as never, 0);
  const after = t.state().heroes.find(x => x.id === "rope")!;
  assert.equal(t.fig("rope").hp, 0);
  assert.equal(after.exhausted, true);
  assert.ok(after.hand.length >= 2, "cards in hand do not matter: HP decided it");
  assert.match(t.state().event ?? "", /rope|Ropewright/i);
});
