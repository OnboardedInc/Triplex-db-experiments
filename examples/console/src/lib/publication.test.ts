import assert from "node:assert/strict";
import test from "node:test";
import { publishVersionLabel } from "./publication.ts";

test("a test-only version between two published versions offers a first publish", () => {
  // A was published, B stayed on test, then C was published.
  assert.equal(publishVersionLabel({ refs: [] }), "Publish version");
});

test("previously published versions offer to publish again, including after rollback", () => {
  assert.equal(publishVersionLabel({ refs: [], wasPublished: true }), "Publish this version again");
});

test("the version selected by live has no publish action, even without history", () => {
  assert.equal(publishVersionLabel({ refs: ["live"], wasPublished: true }), null);
  assert.equal(publishVersionLabel({ refs: ["live"] }), null);
});
