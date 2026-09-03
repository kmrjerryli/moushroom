import test from "node:test";
import assert from "node:assert/strict";
import { mergeAnnotationStates, mergeStates } from "../src/state-merge.js";

test("state is merged entry-by-entry with latest-update-wins", () => {
  const local = {
    settings: { theme: "dark", updatedAt: "2026-01-03T00:00:00.000Z" },
    positions: {
      driveA: { progress: 0.8, updatedAt: "2026-01-03T00:00:00.000Z" },
      driveB: { progress: 0.2, updatedAt: "2026-01-01T00:00:00.000Z" },
    },
    presets: { calm: { name: "Calm", updatedAt: "2026-01-01T00:00:00.000Z" } },
    deletedBooks: { driveOld: { updatedAt: "2026-01-02T00:00:00.000Z" } },
  };
  const remote = {
    settings: { theme: "sepia", updatedAt: "2026-01-02T00:00:00.000Z" },
    positions: {
      driveA: { progress: 0.4, updatedAt: "2026-01-02T00:00:00.000Z" },
      driveB: { progress: 0.6, updatedAt: "2026-01-04T00:00:00.000Z" },
    },
    presets: { calm: { name: "Calm", deleted: true, updatedAt: "2026-01-05T00:00:00.000Z" } },
    deletedBooks: {
      driveOld: { updatedAt: "2026-01-01T00:00:00.000Z" },
      driveGone: { updatedAt: "2026-01-06T00:00:00.000Z" },
    },
  };

  const merged = mergeStates(local, remote);
  assert.equal(merged.settings.theme, "dark");
  assert.equal(merged.positions.driveA.progress, 0.8);
  assert.equal(merged.positions.driveB.progress, 0.6);
  assert.equal(merged.presets.calm.deleted, true);
  assert.equal(merged.deletedBooks.driveOld.updatedAt, "2026-01-02T00:00:00.000Z");
  assert.equal(merged.deletedBooks.driveGone.updatedAt, "2026-01-06T00:00:00.000Z");
  assert.equal(local.presets.calm.deleted, undefined, "inputs remain untouched");
});

test("annotation state keeps independent records and newest edits", () => {
  const merged = mergeAnnotationStates({
    annotations: {
      first: { id: "first", note: "local", updatedAt: "2026-01-03T00:00:00Z" },
      localOnly: { id: "localOnly", updatedAt: "2026-01-01T00:00:00Z" },
    },
  }, {
    annotations: {
      first: { id: "first", note: "remote", updatedAt: "2026-01-02T00:00:00Z" },
      remoteOnly: { id: "remoteOnly", updatedAt: "2026-01-01T00:00:00Z" },
    },
  });

  assert.equal(merged.annotations.first.note, "local");
  assert.equal(merged.annotations.localOnly.id, "localOnly");
  assert.equal(merged.annotations.remoteOnly.id, "remoteOnly");
});
