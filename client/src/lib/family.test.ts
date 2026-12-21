import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directRelation, familySides, generationLabel, kinshipLabels, layoutTree, relationPath, type Edge } from "./family";

// The seed family, by role: amina's parents are joseph + sarah; sarah's parents
// are erisa + esther; joseph's mother is florence; david is amina's brother,
// married to ruth; grace is their daughter.
const edges: Edge[] = [
  { a: "sarah", b: "amina", type: "PARENT" },
  { a: "joseph", b: "amina", type: "PARENT" },
  { a: "sarah", b: "david", type: "PARENT" },
  { a: "joseph", b: "david", type: "PARENT" },
  { a: "sarah", b: "joseph", type: "SPOUSE" },
  { a: "amina", b: "david", type: "SIBLING" },
  { a: "esther", b: "sarah", type: "PARENT" },
  { a: "erisa", b: "sarah", type: "PARENT" },
  { a: "erisa", b: "esther", type: "SPOUSE" },
  { a: "florence", b: "joseph", type: "PARENT" },
  { a: "david", b: "grace", type: "PARENT" },
  { a: "ruth", b: "grace", type: "PARENT" },
  { a: "david", b: "ruth", type: "SPOUSE" },
  { a: "withheld", b: "joseph", type: "SIBLING" },
];
const ids = [...new Set(edges.flatMap((e) => [e.a, e.b]))];

describe("kinship labels", () => {
  const k = kinshipLabels("amina", edges);
  it("names direct and extended relatives", () => {
    assert.equal(k.get("sarah"), "Parent");
    assert.equal(k.get("david"), "Sibling");
    assert.equal(k.get("esther"), "Grandparent");
    assert.equal(k.get("grace"), "Niece or nephew");
    assert.equal(k.get("ruth"), "Sibling-in-law");
    assert.equal(k.get("withheld"), "Aunt or uncle");
  });
  it("reads from the other side too", () => {
    const g = kinshipLabels("grace", edges);
    assert.equal(g.get("amina"), "Aunt or uncle");
    assert.equal(g.get("sarah"), "Grandparent");
  });
});

describe("directRelation", () => {
  it("reads PARENT edges in both directions", () => {
    assert.equal(directRelation("amina", "sarah", edges), "PARENT");
    assert.equal(directRelation("sarah", "amina", edges), "CHILD");
    assert.equal(directRelation("amina", "esther", edges), null);
  });
});

describe("tree layout", () => {
  const t = layoutTree("amina", ids, edges);
  const n = (id: string) => t.nodes.get(id)!;

  it("puts ancestors above and descendants below", () => {
    assert.ok(n("esther").y < n("sarah").y);
    assert.ok(n("sarah").y < n("amina").y);
    assert.ok(n("amina").y < n("grace").y);
    assert.equal(n("amina").y, n("david").y);
  });

  it("never overlaps two cards in a row", () => {
    const byRow = new Map<number, number[]>();
    for (const p of t.nodes.values()) byRow.set(p.y, [...(byRow.get(p.y) ?? []), p.x]);
    for (const xs of byRow.values()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i]! - xs[i - 1]! >= 164, `overlap at ${xs}`);
    }
  });

  it("keeps spouses side by side", () => {
    const step = 164 + 28;
    assert.equal(Math.abs(n("sarah").x - n("joseph").x), step);
    assert.equal(Math.abs(n("david").x - n("ruth").x), step);
  });

  it("places a child under the middle of its parents", () => {
    const mid = (n("david").x + n("ruth").x) / 2;
    assert.ok(Math.abs(n("grace").x - mid) < 1);
  });

  it("emits one descent link per child, with both parents", () => {
    const g = t.links.find((l) => l.kind === "descent" && l.child === "grace");
    assert.ok(g && g.kind === "descent" && g.parents.length === 2);
  });

  it("does not draw a sibling bracket for siblings who share a parent", () => {
    assert.equal(t.links.some((l) => l.kind === "sibling" && [l.a, l.b].includes("amina")), false);
    assert.equal(t.links.some((l) => l.kind === "sibling" && [l.a, l.b].includes("withheld")), true);
  });

  it("seats a parent next to their own sibling, whichever order the data comes in", () => {
    for (const order of [edges, [...edges].reverse()]) {
      const r = layoutTree("amina", ids, order);
      const w = r.nodes.get("withheld")!;
      const j = r.nodes.get("joseph")!;
      const s = r.nodes.get("sarah")!;
      assert.ok(Math.abs(w.x - j.x) < Math.abs(w.x - s.x), "aunt/uncle should sit beside their sibling");
    }
  });

  it("copes with a person with no relatives", () => {
    const solo = layoutTree("x", ["x"], []);
    assert.equal(solo.nodes.size, 1);
    assert.ok(solo.width > 0 && solo.height > 0);
  });
});

describe("relationPath", () => {
  it("walks from the focus to a relative, one relationship at a time", () => {
    assert.deepEqual(relationPath("amina", "esther", edges), [
      { from: "amina", to: "sarah", step: "parent" },
      { from: "sarah", to: "esther", step: "parent" },
    ]);
    assert.deepEqual(relationPath("amina", "grace", edges)?.map((l) => l.step), ["sibling", "child"]);
  });

  it("is empty for the focus and null for someone not connected", () => {
    assert.deepEqual(relationPath("amina", "amina", edges), []);
    assert.equal(relationPath("amina", "nobody", edges), null);
  });
});

describe("familySides", () => {
  const { parents, sideOf } = familySides("amina", edges, (id) => (id === "joseph" ? 0 : 1));
  it("puts each parent's own relatives on that parent's side", () => {
    assert.deepEqual(parents, ["joseph", "sarah"]);
    assert.equal(sideOf.get("florence"), 0);
    assert.equal(sideOf.get("withheld"), 0);
    assert.equal(sideOf.get("esther"), 1);
    assert.equal(sideOf.get("erisa"), 1);
  });

  it("colours no sides when more than two parents are in view", () => {
    const extra = [...edges, { a: "someone", b: "amina", type: "PARENT" }];
    assert.deepEqual(familySides("amina", extra).parents, []);
  });

  it("leaves shared relatives and the focus's own household on neither side", () => {
    for (const id of ["amina", "david", "grace", "ruth"]) assert.equal(sideOf.has(id), false, id);
  });
});

describe("generationLabel", () => {
  it("names rows relative to the focus", () => {
    assert.equal(generationLabel(-2, "Amina"), "Grandparents' generation");
    assert.equal(generationLabel(0, "Amina"), "Amina's generation");
    assert.equal(generationLabel(1, "Amina"), "Children's generation");
    assert.equal(generationLabel(-5, "Amina"), "5 generations up");
  });
});
