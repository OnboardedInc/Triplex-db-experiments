import { derivedSealOn, evaluateOptions, failed, failEvaluation, noteOutput, subjectStopsOn } from "../../../bench/lib/derived-seal.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { W0, sha256 } from "../../../bench/lib/w0-world.ts";
import type { Budget } from "./budget.ts";
import { type Census, installCensus, memberPage, width } from "./census.ts";
import type { CommittedRanges, Coverage } from "./ranges.ts";
import type { ReleaseCopy } from "./copy-plan.ts";
import {
  Documents,
  hash,
  pack,
  unpack,
  type Op,
  type Check,
  type Row,
  type Store,
} from "./store.ts";

export type Release = "R1" | "R2" | "R3";
/**
 * [DX-ACT8, fifth review Y2] The account's stamp (the hash of the code that compiles its notices, and the kernel's) is
 * not this build's: the account was enrolled, or last re-stamped, by another build. Typed, with both stamps, so a caller
 * can tell an upgrade from damage and a rollout can check it before it routes traffic. Nothing was written.
 */
export class CompilerChanged extends Error {
  readonly stored: string;
  readonly running: string;
  readonly what: string;
  constructor(stored: string, running: string, what: string) {
    super("The account's stamp is not this build's (" + what + "): stored " + String(stored).slice(0, 12) + ", this build " +
      running.slice(0, 12) + ". It was enrolled or last re-stamped by another build: finish what it owes on that build, " +
      "then re-stamp it under this one (JoinedAccount.restamp); nothing was written");
    this.stored = stored;
    this.running = running;
    this.what = what;
  }
}
/** [Y2] An earlier stamp of the account: the inputs and kernel identities it carried, and the last notice event written
 * under them (an account is re-stamped only when it owes nothing, so every event up to `through` was settled under it). */
export type EarlierStamp = { inputs: string; evaluator: string; through: number };
export type Cut = { position: number; validTime: string };
export interface Inputs {
  identity: string;
  roster(cut: Cut): Promise<string[]>;
  worlds(subjects: string[], cut: Cut): Promise<W0.World[]>;
  ranges?: Pick<CommittedRanges, "suggest">;
  ownedCommand?(event: Event, owner: string): Promise<boolean>;
  releaseCopy?: Pick<ReleaseCopy, "suggest" | "results">;
  /** [DX-ACT6] The compiled release a stored reference names (TX2_RELEASE_DOCS=ref), checked against its hash. */
  release?(ref: DocumentRef, at: number): Promise<W0.CompiledRelease>;
  /** [DX-ACT8, fifth review Y2] The account's earlier stamps, read when an event carries other identities than this
   * build's: such an event is read only if one of them covers it. Unset: none. */
  earlier?(): Promise<readonly EarlierStamp[]>;
}
/** [DX-ACT6] An activation's definitions by reference: the release hash, the stored root and the document's bytes. */
export type DocumentRef = { release: string; root: string; bytes: number };
export type Selection = { kind: "census" } | { kind: "subjects"; ids: string[] };
export interface Request {
  document?: W0.ReleaseDoc;
  /** [DX-ACT6] Set: the event carries this reference and `document: null` (the document stays in memory here). */
  documentRef?: DocumentRef;
  id: string;
  kind: "activation" | "reconcile" | "erase";
  release: Release;
  validTime: string;
  from: string;
  selection: Selection;
}
export interface Tail {
  recipient?: { sink: string; identity: string };
  custom?: { hash: string; definition: number };
  epoch: string;
  census: Census;
  sequence: number;
  parent: string;
  release: Release | null;
  from: string;
  validTime: string;
  inputs: string;
  evaluator: string;
}
export interface Recipe {
  ownerProof?: string;
  definition?: number;
  version: 1;
  account: string;
  epoch: string;
  sequence: number;
  parent: string;
  old: Release | null;
  next: Release;
  oldHash: string | null;
  nextHash: string;
  document: W0.ReleaseDoc | null;
  documentRef?: DocumentRef;
  from: string;
  validTime: string;
  request: string;
  kind: Request["kind"];
  census: Census;
  selection: Selection;
  inputs: string;
  evaluator: string;
  sourceBefore: number;
}
export type Event = Row<Recipe>;
type Erased = { through: number };
type Work = W0.EvaluationRecord["workItems"];
const kernelDir = new URL("../../../../packages/w0/dist/", import.meta.url);
export const interpreter = hash([
  "W0.publish/notify1-v1",
  ...readdirSync(kernelDir)
    .filter((f) => f.endsWith(".js"))
    .sort()
    .map((f) => [f, sha256(readFileSync(new URL(f, kernelDir)))]),
]);
const releaseIdentity = (r: Release) => W0[r].hash;
const receiptsAt = (s: string, n: number) => "erase-proof:" + hash(s) + ":" + n;
export class Notices {
  budget?: Budget;
  readonly db: Documents;
  readonly inputs: Inputs;
  constructor(store: Store, account: string, inputs: Inputs) {
    this.db = new Documents(store, account);
    this.inputs = inputs;
  }
  async create(epoch: string, validTime: string, recipient?: Tail["recipient"]) {
    assert(epoch && W0.isInstant(validTime));
    const at = await this.db.head(),
      roster = await this.inputs.roster({ position: at, validTime });
    const census = await installCensus(this.db, roster);
    const tail: Tail = {
      ...(recipient ? { recipient } : {}),
      epoch,
      census,
      sequence: 0,
      parent: hash([this.db.prefix, epoch, census]),
      release: null,
      from: validTime,
      validTime,
      inputs: this.inputs.identity,
      evaluator: interpreter,
    };
    return this.db.commit(
      "genesis",
      tail,
      [this.db.put("tail", tail), this.db.put("erasure", 0)],
      [this.db.guard("tail", undefined)],
    );
  }
  async observe() {
    return this.db.get<Tail>("tail", await this.db.head());
  }
  async event(n: number, at: number) {
    const e = await this.db.get<Recipe>("event:" + n, at);
    // [DX-ACT8, fifth review Y2] An event written under an earlier stamp of the account (before its re-stamp, when it
    // owed nothing) is read, never reopened; any other identity is a typed refusal.
    if (e.value.inputs !== this.inputs.identity || e.value.evaluator !== interpreter) {
      const covered = (await this.inputs.earlier?.())?.some((x) =>
        x.inputs === e.value.inputs && x.evaluator === e.value.evaluator && n <= x.through);
      if (!covered)
        throw new CompilerChanged(e.value.inputs === this.inputs.identity ? e.value.evaluator : e.value.inputs,
          e.value.inputs === this.inputs.identity ? interpreter : this.inputs.identity, "notice event " + n);
      return this.checkedEvent(e, n, e.value.inputs, e.value.evaluator);
    }
    return this.checkedEvent(e, n);
  }
  checkedEvent(e: Event, n: number, inputs = this.inputs.identity, evaluator = interpreter) {
    const r = e.value;
    assert(
      r.version === 1 &&
        r.sequence === n &&
        r.account === this.db.prefix &&
        r.inputs === inputs &&
        r.evaluator === evaluator &&
        (r.definition !== undefined
          ? Number.isSafeInteger(r.definition) && r.definition > 0 && r.definition <= n
          : r.nextHash === releaseIdentity(r.next)) &&
        (r.kind === "activation"
          ? r.documentRef
            ? r.document === null && r.documentRef.release === r.nextHash
            : r.document && r.document.name === r.next && "sha256:" + hash(r.document) === r.nextHash
          : r.document === null && r.documentRef === undefined) &&
        (r.old
          ? typeof r.oldHash === "string" && /^sha256:[a-f0-9]{64}$/.test(r.oldHash)
          : r.oldHash === null) &&
        r.sourceBefore < e.at,
    );
    return e;
  }
  // [DX-STG1] Why: both activation hosts append these operations in their own guarded transaction. The stored event's assertion position is A. Rejected: guessing A or enqueuing a second transaction after the release ACK.
  plan(tail: Row<Tail>, req: Request, owner?: string) {
    const old = tail.value;
    // [DX-ACT8, fifth review Y2] A typed refusal when the account's tail carries another build's stamp.
    if (old.inputs !== this.inputs.identity) throw new CompilerChanged(old.inputs, this.inputs.identity, "the notice tail");
    if (old.evaluator !== interpreter) throw new CompilerChanged(old.evaluator, interpreter, "the notice tail's kernel");
    assert(
      tail.key === "tail" &&
        old.inputs === this.inputs.identity &&
        old.evaluator === interpreter &&
        W0.isInstant(req.validTime) &&
        W0.isInstant(req.from),
    );
    assert(
      req.validTime >= old.validTime &&
        req.from <= req.validTime &&
        /^[a-zA-Z0-9_.:-]{1,160}$/.test(req.id),
    );
    if (req.kind === "activation")
      assert(
        req.selection.kind === "census" && (!old.release || req.from >= old.from),
        "Release must win at live time",
      );
    else assert(req.release === old.release && req.from === old.from, "Stale release admission");
    if (req.selection.kind === "subjects")
      assert(
        req.selection.ids.length <= width &&
          req.selection.ids.every((id, i, a) => W0.isPlacementId(id) && (!i || id > a[i - 1]!)),
      );
    const sequence = old.sequence + 1;
    if (req.document)
      assert(
        req.kind === "activation" && req.document.name === req.release,
        "Release document belongs to a different intent",
      );
    const policy = req.document ? W0.compileRelease(req.document) : W0[req.release];
    const priorHash = old.custom?.hash ?? (old.release ? releaseIdentity(old.release) : null);
    const custom =
      req.kind === "activation"
        ? policy.hash !== releaseIdentity(req.release)
          ? { hash: policy.hash, definition: sequence }
          : undefined
        : old.custom;

    if (owner !== undefined) {
      assert(
        this.inputs.ownedCommand && req.kind === "reconcile" && req.selection.kind === "subjects",
      );
      assert.deepEqual(req.selection.ids, [owner]);
    }
    const recipe: Recipe = {
      version: 1,
      account: this.db.prefix,
      epoch: old.epoch,
      sequence,
      parent: old.parent,
      old: old.release,
      next: req.release,
      oldHash: priorHash,
      nextHash: custom?.hash ?? releaseIdentity(req.release),
      ...(custom ? { definition: custom.definition } : {}),
      document: req.kind === "activation" && !req.documentRef ? policy.doc : null,
      ...(req.kind === "activation" && req.documentRef
        ? (assert.equal(req.documentRef.release, policy.hash), { documentRef: req.documentRef })
        : {}),
      from: req.from,
      validTime: req.validTime,
      request: req.id,
      kind: req.kind,
      census: old.census,
      // [DX-STG1] Why: generic source ops do not attest the full reverse dependency
      // closure at the predecessor and committed cuts, including valid-time changes.
      // Rejected: trusting the caller's subjects without the joined command witness.
      selection: owner === undefined ? { kind: "census" } : { kind: "subjects", ids: [owner] },
      ...(owner === undefined ? {} : { ownerProof: hash([old.census, tail.at, req.id, owner]) }),
      inputs: old.inputs,
      evaluator: interpreter,
      sourceBefore: tail.at,
    };
    const next: Tail = {
      ...old,
      sequence,
      parent: hash(recipe),
      release: req.release,
      from: req.from,
      validTime: req.validTime,
    };
    if (custom) next.custom = custom;
    else delete next.custom;
    return {
      recipe,
      operations: [...this.db.change("tail", tail, next), this.db.put("event:" + sequence, recipe)],
      preconditions: [this.db.guard("tail", tail)],
    };
  }
  async append(tail: Row<Tail>, req: Request, sourceOps: Op[] = [], sourceChecks: Check[] = []) {
    assert(req.kind !== "erase", "Use erase before removing protected source bytes");
    assert(sourceOps.every((o) => o.op === "retract" || !o.entityId.startsWith("notice:v1:")));
    const id = "event-command:" + req.id,
      intent = [req, sourceOps, sourceChecks];
    const prior = await this.db.original(id, intent);
    if (prior) return prior;
    const p = this.plan(tail, req);
    return this.db.commit(
      id,
      intent,
      [...sourceOps, ...p.operations],
      [...sourceChecks, ...p.preconditions],
    );
  }
  async requireCoverage(e: Event) {
    // [DX-STG1] Why: an event already written with the old caller list can
    // contain real unpaid debt outside that list. Rejected: advancing its
    // cursor or retroactively treating an already paid span as a whole census.
    const r = e.value;
    if (r.selection.kind === "census") return;
    const [owner] = r.selection.ids;
    assert(
      owner &&
        r.selection.ids.length === 1 &&
        r.kind === "reconcile" &&
        r.ownerProof === hash([r.census, r.sourceBefore, r.request, owner]) &&
        this.inputs.ownedCommand &&
        (await this.inputs.ownedCommand(e, owner)),
      "Legacy selection lacks coverage proof",
    );
  }
  async members(e: Event, start: number) {
    await this.requireCoverage(e);
    return e.value.selection.kind === "census"
      ? memberPage(this.db, e.value.census, start, e.at)
      : e.value.selection.ids.slice(start, start + width);
  }
  async coverage(e: Event, ledger: Documents, at: number) {
    if (e.value.kind === "erase") return;
    const row = await ledger.row<string>("range:" + e.value.sequence, at);
    if (!row) return;
    const saved = unpack<{ assertion: string; recipe: string; coverage: Coverage }>(row.value);
    assert(saved.assertion === e.id && saved.recipe === hash(e.value));
    return saved.coverage;
  }
  async select(e: Event, ledger: Documents, at: number, sourceAt: number, start: number) {
    await this.requireCoverage(e);
    if (e.value.selection.kind === "subjects") return { coverage: undefined };
    const previous = await this.coverage(e, ledger, at);
    if (previous || start !== 0) return { coverage: previous };
    const planner = e.value.kind === "activation" ? this.inputs.releaseCopy : this.inputs.ranges;
    const coverage = await planner?.suggest(this, e, sourceAt);
    return {
      coverage,
      write: coverage
        ? ledger.put(
            "range:" + e.value.sequence,
            pack({
              assertion: e.id,
              recipe: hash(e.value),
              coverage,
            }),
          )
        : undefined,
    };
  }
  /** [DX-ERA4, third review T1] `kept`: per subject, the work items it held at its last recording that a removed value's
   * read may keep (W0-1.2 7.0); only under TX2_DERIVED_SEAL. */
  async work(e: Event, ids: string[], at: number, kept?: ReadonlyMap<string, readonly string[]>): Promise<Work[]> {
    await this.requireCoverage(e);
    const markers = await this.db.rows<Erased>(
      ids.map((s) => "erased:" + s),
      at,
    );
    const frozen = ids.filter(
      (s) => (markers.get("erased:" + s)?.value.through ?? 0) >= e.value.sequence,
    );
    const proofs = await this.db.rows<{ event: string; subject: string; items: string }>(
      frozen.map((s) => receiptsAt(s, e.value.sequence)),
      at,
    );
    const fresh = ids.filter((s) => !proofs.has(receiptsAt(s, e.value.sequence)));
    // [DX-ERA4] An erase proof keeps a subject's work items in clear on purpose; under TX2_DERIVED_SEAL it is never served.
    assert(!derivedSealOn() || proofs.size === 0, "TX2_DERIVED_SEAL refuses a subject with an erase proof");
    assert.equal(
      fresh.length + frozen.length,
      ids.length,
      "Erased delivery has no replay-safe preimage",
    );
    const worlds = fresh.length
      ? await this.inputs.worlds(fresh, { position: e.at, validTime: e.value.validTime })
      : [];
    assert.deepEqual(
      worlds.map((w) => w.subject),
      fresh,
    );
    let policy = W0.RELEASES_BY_HASH.get(e.value.nextHash);
    if (!policy) {
      assert(e.value.definition, "Unregistered release");
      const origin =
        e.value.document || e.value.documentRef ? e : await this.event(e.value.definition, e.at);
      assert(
        origin.value.kind === "activation" &&
          origin.value.epoch === e.value.epoch &&
          origin.value.nextHash === e.value.nextHash &&
          (origin.value.document || origin.value.documentRef),
      );
      if (origin.value.documentRef) {
        assert(this.inputs.release, "A release by reference needs its definitions reader");
        policy = await this.inputs.release(origin.value.documentRef, origin.at);
      } else policy = W0.compileRelease(origin.value.document!);
      assert.equal(policy.hash, e.value.nextHash);
    }
    const by = new Map<string, Work>();
    const began = this.budget ? performance.timeOrigin + performance.now() : 0;
    for (const world of worlds) {
      const unbuilt = (world as { buildFailed?: string }).buildFailed ??
        (failEvaluation.subject === world.subject ? "W0.E_VALUE (injected for " + world.subject + ")" : undefined);
      if (unbuilt !== undefined) {
        if (!subjectStopsOn()) throw Error(unbuilt);
        by.set(world.subject, failed("EvaluationFailed", unbuilt) as unknown as Work);
        continue;
      }
      const result = W0.evaluateWorld(
        world,
        policy,
        { tx: e.at, validTime: e.value.validTime },
        evaluateOptions(kept?.get(world.subject)),
      );
      // [DX-ERA4, third review T2] one subject never stops an account: its failed evaluation is a named failure in its
      // place (the recorder records a stop for it and goes on); without the option it fails the frame, as before
      if ("error" in result) {
        if (!subjectStopsOn()) throw Error(result.error + " for " + world.subject);
        by.set(world.subject, failed("EvaluationFailed", result.error) as unknown as Work);
        continue;
      }
      // [DX-ERA4] TX2_DERIVED_SEAL=1: the evaluation carries the rows of its world (DERIVED-COPIES.md 3.2).
      by.set(world.subject, noteOutput(result.workItems, world));
    }
    this.budget?.mark("kernel", began, { evaluations: worlds.length });
    return ids.map((s) => {
      const sealed = proofs.get(receiptsAt(s, e.value.sequence))?.value;
      if (!sealed) return by.get(s)!;
      assert(sealed.subject === s && sealed.event === hash([e.at, e.value]));
      return unpack<Work>(sealed.items);
    });
  }
  async erase(tail: Row<Tail>, req: Request, sourceOps: Op[], sourceChecks: Check[] = []) {
    assert(
      req.kind === "erase" && req.selection.kind === "subjects" && req.selection.ids.length === 1,
    );
    const subject = req.selection.ids[0]!,
      id = "event-command:" + req.id,
      intent = [req, sourceOps, sourceChecks];
    const original = await this.db.original(id, intent);
    if (original) return original;
    const p = this.plan(tail, req),
      at = await this.db.head(),
      guard = await this.db.get<number>("erasure", at);
    const key = "erased:" + subject,
      prev = await this.db.row<Erased>(key, at),
      proofs: Op[] = [];
    // [DX-STG1] Why: an owed EVSUB can depend on a value that will become unreadable at every old pin. Freeze only W0's replay-safe work records before erasure, even for a stalled receiver. Rejected: silently re-evaluating an old event with the erased marker.
    for (let i = (prev?.value.through ?? 0) + 1; i <= tail.value.sequence; i++) {
      const e = await this.event(i, at),
        census = e.value.census;
      await this.requireCoverage(e);
      const members = await this.inputs.roster({ position: e.at, validTime: e.value.validTime });
      assert.equal(hash(members), census.members);
      if (!members.includes(subject)) continue;
      const [items] = await this.work(e, [subject], at);
      proofs.push(
        this.db.put(receiptsAt(subject, i), {
          subject,
          event: hash([e.at, e.value]),
          items: pack(items),
        }),
      );
    }
    return this.db.commit(
      id,
      intent,
      [
        ...sourceOps,
        ...proofs,
        ...this.db.change(key, prev, { through: tail.value.sequence }),
        ...this.db.change("erasure", guard, guard.value + 1),
        ...p.operations,
      ],
      [...sourceChecks, ...p.preconditions, this.db.guard("erasure", guard)],
    );
  }
}
