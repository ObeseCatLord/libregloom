// The tooltips explain every condition, element, loss and persistent mark; the official icon pack ships with its licence.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GLOSSARY, glossOf } from "../../src/ui/glossary";
import { conditionNames, elementNames } from "../../src/play/rules";

test("every condition, element, loss and persistent has a name and a mechanic line", () => {
  for (const key of [...conditionNames, "curse", "bless", ...elementNames, "lost", "persistent", "consume", "infuse"]) {
    const g = glossOf(key);
    assert.ok(g, key + " has a tooltip");
    assert.ok(g!.name.length > 2 && g!.text.length > 30 && g!.text.length < 260, key + ": a line or two");
  }
  assert.match(GLOSSARY.poison.text, /extra damage/);
  assert.match(GLOSSARY.wound.text, /start of each of its turns/);
});

test("the Gloomhaven icon pack carries its CC BY-NC-SA licence and a provenance row per icon", () => {
  const dir = "src/ui/icons/gloomhaven";
  assert.ok(existsSync(dir + "/LICENSE.md"));
  const lic = readFileSync(dir + "/LICENSE.md", "utf8");
  assert.match(lic, /CC BY-NC-SA 4.0/);
  assert.match(lic, /Cephalofair/);
  assert.match(lic, /boardgamegeek.com\/thread\/1733586\/files-for-creation/);
  assert.match(lic, /Unlicense/);
  const svgs = readdirSync(dir).filter(f => f.endsWith(".svg"));
  assert.ok(svgs.length >= 30);
  for (const f of svgs) assert.ok(lic.includes("| " + f.replace(".svg", "") + " |"), f + " in the provenance list");
  assert.match(readFileSync("README.md", "utf8"), /CC BY-NC-SA/);
});
