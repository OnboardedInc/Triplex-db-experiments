import { KvTriples, Triples } from "@triplex-build/triplex";
import { ConfigStore } from "@triplex-build/triplex/config";
import {
  EntityHttp,
  HttpAuthorizationAllowAll,
} from "@triplex-build/triplex-http";
import { Effect, Layer, References } from "effect";
import { HttpRouter } from "effect/http";

import {
  certification,
  typeFromInput,
} from "./entity-types-at-runtime-input.ts";

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const triples = yield* Triples;

  // #region server
  // One REST handler, built once over the store. Nothing below rebuilds or restarts it.
  const database = yield* Effect.context<Triples | ConfigStore.ConfigStore>();
  const api = HttpRouter.toWebHandler(
    EntityHttp.layer({ basePath: "/api" }).pipe(
      Layer.provide(HttpAuthorizationAllowAll),
      Layer.provide(Layer.succeedContext(database)),
    ),
    {
      disableLogger: true,
      // The REST layer logs each refused request; the replies below say the same thing.
      middleware: (app) =>
        Effect.provideService(app, References.MinimumLogLevel, "None"),
    },
  );
  const call = (
    method: string,
    path: string,
    attributes?: Record<string, string>,
  ) =>
    Effect.promise(async () => {
      const response = await api.handler(
        new Request(`http://localhost/api/rest/${path}`, {
          method,
          ...(attributes === undefined
            ? {}
            : {
                body: JSON.stringify({ attributes }),
                headers: { "content-type": "application/json" },
              }),
        }),
      );
      const text = await response.text();
      return {
        status: response.status,
        body: text === "" ? null : JSON.parse(text),
      };
    });
  const show = (response: { status: number; body: unknown }) =>
    console.log(response.status, JSON.stringify(response.body));
  // #endregion server

  // #region before
  show(yield* call("GET", "latest/certifications"));
  // #endregion before

  // #region on-test
  const Certification = typeFromInput(certification);
  const v1 = yield* config.commit({
    label: "certifications-1",
    objects: yield* Certification.nodes,
    ref: "test",
  });
  show(yield* call("GET", "latest/certifications"));
  show(yield* call("GET", `${v1.snapshot.id}/certifications`));
  const contract = yield* call("GET", `${v1.snapshot.id}/openapi.json`);
  for (const [path, methods] of Object.entries(contract.body.paths)) {
    console.log(
      path.replace(v1.snapshot.id, "<version ID>"),
      Object.keys(methods as object),
    );
  }
  show(
    yield* call("POST", `${v1.snapshot.id}/certifications`, {
      ":certification/name": "Forklift",
      ":certification/status": "valid",
    }),
  );
  // #endregion on-test

  // #region publish
  yield* config.setRef("live", v1.snapshot.id);
  const forklift = yield* call("POST", "latest/certifications", {
    ":certification/name": "Forklift",
    ":certification/status": "valid",
    ":certification/expires": "2027-06-30",
  });
  show(forklift);
  const published = yield* call("GET", "latest/openapi.json");
  console.log(
    Object.keys(published.body.paths["/api/rest/latest/certifications"]),
  );
  // #endregion publish

  // #region journal
  const labels = new Map<string, string>([[v1.snapshot.id, v1.snapshot.label]]);
  const commits = yield* triples.transactions({ after: 0, limit: 10 });
  for (const t of commits.transactions) {
    console.log(t.position, t.actor ?? "(no actor)", t.changes.length, "facts");
  }
  // #endregion journal

  // #region refused
  show(
    yield* call("POST", "latest/certifications", {
      ":certification/name": "First aid",
      ":certification/status": "approved",
    }),
  );
  show(
    yield* call("POST", "latest/certifications", {
      ":certification/status": "pending",
    }),
  );
  show(
    yield* call("POST", "latest/certifications", {
      ":certification/name": "First aid",
      ":certification/status": "pending",
      ":certification/issuer": "Red Cross",
    }),
  );
  // #endregion refused

  // #region next
  const CertificationV2 = typeFromInput({
    ...certification,
    attributes: [
      ...certification.attributes,
      { key: ":certification/issuer", valueType: "text" },
    ],
  });
  const v2 = yield* config.commit({
    label: "certifications-2",
    objects: yield* CertificationV2.nodes,
    ref: "test",
  });
  labels.set(v2.snapshot.id, v2.snapshot.label);
  yield* config.setRef("live", v2.snapshot.id);
  const firstAid = yield* call("POST", "latest/certifications", {
    ":certification/name": "First aid",
    ":certification/status": "pending",
    ":certification/issuer": "Red Cross",
  });
  show(firstAid);
  // #endregion next

  // #region old-record
  show(yield* call("GET", `latest/certifications/${forklift.body.id}`));
  // #endregion old-record

  // #region back
  yield* config.setRef("live", v1.snapshot.id);
  show(yield* call("GET", `latest/certifications/${firstAid.body.id}`));
  const stored = yield* triples.entity(firstAid.body.id);
  console.log(
    stored
      .map((fact) => fact.attribute)
      .sort()
      .join(" "),
  );
  // #endregion back

  // #region replace-old
  // Still under certifications-1: replace each record with a new status.
  show(
    yield* call("PUT", `latest/certifications/${forklift.body.id}`, {
      ":certification/name": "Forklift",
      ":certification/status": "expired",
      ":certification/expires": "2027-06-30",
    }),
  );
  show(
    yield* call("PUT", `latest/certifications/${firstAid.body.id}`, {
      ":certification/name": "First aid",
      ":certification/status": "valid",
    }),
  );
  // #endregion replace-old

  // #region back-again
  yield* config.setRef("live", v2.snapshot.id);
  show(yield* call("GET", `latest/certifications/${firstAid.body.id}`));
  // #endregion back-again

  // #region pinned
  for (const record of [forklift, firstAid]) {
    const journal = yield* triples.transactionsForEntity(record.body.id);
    const saves = [...journal.transactions]
      .sort((a, b) => a.position - b.position)
      .map(
        (t) =>
          `position ${t.position} under ${labels.get(t.configSnapshot ?? "")}`,
      );
    console.log(
      record.body.attributes[":certification/name"],
      saves.join(", "),
    );
  }
  // #endregion pinned

  // #region retype
  // certifications-3 gives :certification/expires a new value type, number instead of date.
  const CertificationV3 = typeFromInput({
    ...certification,
    attributes: [
      { key: ":certification/name", valueType: "text", required: true },
      {
        key: ":certification/status",
        valueType: "enumOf",
        enumValues: ["pending", "valid", "expired"],
        required: true,
      },
      { key: ":certification/expires", valueType: "number" },
      { key: ":certification/issuer", valueType: "text" },
    ],
  });
  const v3 = yield* config.commit({
    label: "certifications-3",
    objects: yield* CertificationV3.nodes,
    ref: "test",
  });
  console.log(
    v3.transaction.position,
    v3.created.map((revision) => `${revision.kind} ${revision.key}`),
  );
  yield* config.setRef("live", v3.snapshot.id);
  show(yield* call("GET", `latest/certifications/${forklift.body.id}`));
  show(yield* call("GET", `latest/certifications/${firstAid.body.id}`));
  const list = yield* call("GET", "latest/certifications");
  console.log(list.status, list.body.code);
  // #endregion retype

  // #region retype-back
  yield* config.setRef("live", v2.snapshot.id);
  show(yield* call("GET", `latest/certifications/${forklift.body.id}`));
  // #endregion retype-back

  yield* Effect.promise(() => api.dispose());
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
