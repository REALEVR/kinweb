import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeFamily, type KinEdge } from "./kin";

const parent = (a: string, b: string): KinEdge => ({ personAId: a, personBId: b, type: "PARENT", confirmed: true });
const spouse = (a: string, b: string): KinEdge => ({ personAId: a, personBId: b, type: "SPOUSE", confirmed: true });
const sibling = (a: string, b: string): KinEdge => ({ personAId: a, personBId: b, type: "SIBLING", confirmed: true });
const family = (edges: KinEdge[]) => closeFamily(["me"], edges);

const TREE = [
  parent("mum", "me"), parent("dad", "me"), parent("mum", "sis"), parent("sis", "niece"), parent("niece", "grandniece"),
  parent("gran", "mum"), parent("gran", "aunt"), parent("aunt", "cousin"), parent("cousin", "cousinsChild"),
  spouse("cousin", "cousinsWife"), parent("cousinsWifesMum", "cousinsWife"),
  parent("greatGran", "gran"), parent("greatGran", "greatAunt"), parent("greatAunt", "mumsCousin"),
  spouse("me", "partner"), parent("partnersMum", "partner"), parent("partnersMum", "partnersSis"), parent("partnersGran", "partnersMum"),
  parent("me", "kid"), parent("kid", "grandkid"), parent("grandkid", "greatGrandkid"),
];

describe("close family", () => {
  const close = family(TREE);
  it("goes up to first cousins, and down through my own line", () => {
    for (const id of ["me", "mum", "dad", "sis", "niece", "gran", "aunt", "cousin", "cousinsWife", "partner", "partnersMum", "partnersSis", "kid", "grandkid", "greatGrandkid"]) {
      assert.ok(close.has(id), id);
    }
  });
  it("stops there", () => {
    for (const id of ["greatGran", "greatAunt", "mumsCousin", "cousinsChild", "grandniece", "cousinsWifesMum", "partnersGran"]) {
      assert.ok(!close.has(id), id);
    }
  });
  it("reads a sibling link as sharing a parent", () => {
    const close = family([sibling("me", "sis"), parent("dad", "sis"), sibling("dad", "uncle"), parent("uncle", "cousin"),
      parent("cousin", "far"), parent("grandad", "uncle"), sibling("sis", "bro")]);
    assert.deepEqual([...close].sort(), ["bro", "cousin", "dad", "grandad", "me", "sis", "uncle"]);
  });
  it("includes step-family and a child's other parent, but not their relatives", () => {
    const close = family([parent("mum", "me"), spouse("mum", "stepdad"), parent("stepdad", "stepsis"), parent("stepsis", "x"),
      parent("me", "kid"), parent("ex", "kid"), parent("exsMum", "ex")]);
    assert.deepEqual([...close].sort(), ["ex", "kid", "me", "mum", "stepdad", "stepsis"]);
  });
  it("survives loops, and nobody at all", () => {
    assert.deepEqual([...family([parent("me", "a"), parent("a", "me"), spouse("me", "me")])].sort(), ["a", "me"]);
    assert.deepEqual([...closeFamily([], TREE)], []);
  });
});
