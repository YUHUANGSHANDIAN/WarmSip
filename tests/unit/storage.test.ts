import { saveGift } from "../../src/storage/gift";
import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { zipSync, strToU8 } from "fflate";
import Dexie from "dexie";
import {
  WarmDatabase,
  saveRecord,
  saveLinkedOrder,
  softDelete,
  restoreRecord,
  permanentlyDelete,
} from "../../src/storage/db";
import {
  exportBackup,
  readBackup,
  importBackup,
  previewBackup,
  confirmBackupImport,
  readLegacy,
} from "../../src/storage/backup";
import { sha256 } from "../../src/storage/media";
import {
  newEntity,
  mapSchema,
  placeSchema,
  profileSchema,
  orderSchema,
  recommendationSchema,
  capsuleSchema,
  snapshot,
} from "../../shared/domain";
let db: WarmDatabase;
beforeEach(() => {
  db = new WarmDatabase(`test-${crypto.randomUUID()}`);
});
afterEach(async () => {
  await db.delete();
});
async function fixture() {
  const profile = profileSchema.parse({
    ...newEntity(),
    name: "家人",
    city: "杭州",
  });
  const map = mapSchema.parse({
    ...newEntity(),
    title: "一起探索",
    profileId: profile.id,
  });
  const place = placeSchema.parse({
    ...newEntity(),
    mapId: map.id,
    name: "喜欢的小店",
    note: "私人记录",
    profileId: profile.id,
  });
  await db.profiles.add(profile);
  await db.maps.add(map);
  await db.places.add(place);
  return { profile, map, place };
}
describe("transactional local storage", () => {
  it("migrates a version 1 database in place without losing the profile", async () => {
    const name = `migration-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(1).stores({
      profiles: "id,updatedAt",
      maps: "id,updatedAt,lastViewedAt",
      places: "id,mapId,status,updatedAt",
      recommendations: "id,createdAt,profileId",
      orders: "id,updatedAt",
      capsules: "id,openDate",
      media: "id",
      settings: "id",
    });
    await old.open();
    await old.table("profiles").add({
      id: "legacy-profile",
      name: "旧档案",
      city: "杭州",
      relation: "朋友",
      likes: "",
      allergies: "",
      health: "",
      diet: "",
      note: "",
      anniversaries: [],
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
    });
    old.close();
    const migrated = new WarmDatabase(name);
    try {
      const profile = await migrated.profiles.get("legacy-profile");
      expect(profile).toMatchObject({
        name: "旧档案",
        archivedAt: null,
        tags: [],
        budgetMin: 0,
      });
    } finally {
      await migrated.delete();
    }
  });
  it("preserves two independent maps through edit, delete and restore", async () => {
    const a = await fixture();
    const b = await fixture();
    await saveRecord(
      "places",
      { ...a.place, status: "visited", visitedAt: "2026-11-03" },
      db,
    );
    await softDelete("maps", a.map.id, db);
    expect((await db.places.get(a.place.id))?.deletedAt).not.toBeNull();
    expect((await db.places.get(b.place.id))?.deletedAt).toBeNull();
    await restoreRecord("maps", a.map.id, db);
    expect(await db.places.get(a.place.id)).toMatchObject({
      status: "visited",
      deletedAt: null,
      visitedAt: "2026-11-03",
    });
  });
  it("does not restore a previously deleted place when restoring its map", async () => {
    const { map, place } = await fixture();
    await softDelete("places", place.id, db);
    await softDelete("maps", map.id, db);
    await restoreRecord("maps", map.id, db);
    expect((await db.places.get(place.id))?.deletedAt).not.toBeNull();
  });
  it("does not destroy order snapshots or profiles with a map", async () => {
    const { map, place, profile } = await fixture();
    const order = orderSchema.parse({
      ...newEntity(),
      title: "小心意",
      placeId: place.id,
      placeSnapshot: snapshot(place),
    });
    await db.orders.add(order);
    await softDelete("maps", map.id, db);
    await permanentlyDelete("maps", map.id, db);
    expect(await db.places.get(place.id)).toBeUndefined();
    expect((await db.orders.get(order.id))?.placeSnapshot?.name).toBe(
      place.name,
    );
    expect(await db.profiles.get(profile.id)).toBeDefined();
  });
  it("reports an actual write failure and retains existing records", async () => {
    const { map } = await fixture();
    db.maps.hook("updating", () => {
      throw new DOMException("disk full", "QuotaExceededError");
    });
    await expect(
      saveRecord("maps", { ...map, title: "不应写入" }, db),
    ).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect((await db.maps.get(map.id))?.title).toBe("一起探索");
  });
  it("persists records after closing and reopening the database", async () => {
    const { map } = await fixture();
    db.close();
    await db.open();
    expect((await db.maps.get(map.id))?.title).toBe("一起探索");
  });
});
describe("gift destinations", () => {
  async function recommendation() {
    const gift = recommendationSchema.parse({
      ...newEntity(),
      city: "成都",
      result: {
        summary: "选花",
        items: [{ name: "花束" }],
        healthTips: [],
        blessing: "好心情",
      },
    });
    await db.recommendations.add(gift);
    return gift;
  }
  it("round-trips a new place, order and recommendation in a fresh database", async () => {
    const { map } = await fixture();
    const gift = await recommendation();
    const order = await saveGift(gift, { mapId: map.id, name: "街角花店" }, db);
    const target = new WarmDatabase("restore-" + crypto.randomUUID());
    try {
      await importBackup(
        await readBackup(new File([await exportBackup(db)], "gift.zip")),
        target,
      );
      expect(await target.places.get(order.placeId)).toMatchObject({
        orderId: order.id,
        status: "toGift",
        city: "成都",
      });
      expect(await target.orders.get(order.id)).toMatchObject({
        recommendationId: gift.id,
        placeSnapshot: { name: "街角花店" },
      });
      expect(await target.recommendations.get(gift.id)).toEqual(gift);
    } finally {
      await target.delete();
    }
  });
  it("keeps existing links and rejects a stale destination", async () => {
    const { map, place } = await fixture();
    const gift = await recommendation();
    const link = { mapId: map.id, placeId: place.id };
    const order = await saveGift(gift, link, db);
    await expect(saveGift(gift, link, db)).resolves.toEqual(order);
    await expect(saveGift(await recommendation(), link, db)).rejects.toThrow("已关联");
    expect(await db.orders.count()).toBe(1);
    expect((await db.places.get(place.id))?.orderId).toBe(order.id);
  });
  it("saves only one order and place when two connections submit the same recommendation", async () => {
    const { map } = await fixture();
    const gift = await recommendation();
    const other = new WarmDatabase(db.name);
    try {
      const destination = { mapId: map.id, name: "新地点" };
      const [first, second] = await Promise.all([
        saveGift(gift, destination, db),
        saveGift(gift, destination, other),
      ]);
      expect(first.id).toBe(second.id);
      expect(await db.orders.count()).toBe(1);
      expect(await db.places.count()).toBe(2);
    } finally {
      other.close();
    }
  });
  it("rolls back the new place if order creation fails", async () => {
    const { map } = await fixture();
    const gift = await recommendation();
    db.orders.hook("creating", () => {
      throw new Error("storage full");
    });
    await expect(
      saveGift(gift, { mapId: map.id, name: "不应写入" }, db),
    ).rejects.toThrow("storage full");
    expect(await db.places.count()).toBe(1);
    expect(await db.orders.count()).toBe(0);
  });
  it("moves an order's reverse link atomically and refuses a place claimed by another order", async () => {
    const { map, place } = await fixture();
    const newPlace = placeSchema.parse({ ...newEntity(), mapId: map.id, name: "另一个地点" });
    await db.places.add(newPlace);
    const gift = await recommendation();
    const order = await saveGift(gift, { mapId: map.id, placeId: place.id }, db);
    const moved = await saveLinkedOrder({ ...order, placeId: newPlace.id }, db);
    expect((await db.places.get(place.id))?.orderId).toBe("");
    expect((await db.places.get(newPlace.id))?.orderId).toBe(order.id);
    expect(moved.placeSnapshot?.name).toBe(newPlace.name);
    const other = orderSchema.parse({ ...newEntity(), title: "另一份心意", placeId: newPlace.id });
    await expect(saveLinkedOrder(other, db)).rejects.toThrow("已关联另一份心意");
    expect(await db.orders.count()).toBe(1);
    expect((await db.places.get(newPlace.id))?.orderId).toBe(order.id);
  });
});
describe("portable backups", () => {
  it("round trips metadata and real image bytes", async () => {
    const { place } = await fixture();
    const bytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aEmkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const id = await sha256(bytes);
    await db.media.add({
      id,
      blob: new Blob([bytes], { type: "image/png" }),
      mime: "image/png",
      size: bytes.length,
      createdAt: Date.now(),
      width: 1,
      height: 1,
    });
    await db.places.update(place.id, { photoIds: [id] });
    const archive = await exportBackup(db);
    const bundle = await readBackup(new File([archive], "backup.zip"));
    expect(bundle.media[0].id).toBe(id);
    expect(new Uint8Array(await bundle.media[0].blob.arrayBuffer())).toEqual(
      bytes,
    );
    const target = new WarmDatabase(`restore-${crypto.randomUUID()}`);
    try {
      const result = await importBackup(bundle, target);
      expect(result.imported).toBe(3);
      expect((await target.places.get(place.id))?.photoIds).toEqual([id]);
      expect((await importBackup(bundle, target)).imported).toBe(0);
    } finally {
      await target.delete();
    }
  });
  it("includes capsule-only photos but keeps them out of single-map exports", async () => {
    const { map } = await fixture();
    const bytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aEmkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const id = await sha256(bytes);
    await db.media.add({
      id,
      blob: new Blob([bytes], { type: "image/png" }),
      mime: "image/png",
      size: bytes.length,
      createdAt: 1,
      width: 1,
      height: 1,
    });
    await db.capsules.add(
      capsuleSchema.parse({
        ...newEntity(),
        title: "生日",
        content: "一张照片",
        openDate: "2028-01-01",
        timeZone: "Asia/Shanghai",
        photoIds: [id],
      }),
    );
    const read = async (mapId?: string) =>
      readBackup(new File([await exportBackup(db, mapId)], "test.zip"));
    expect((await read(map.id)).media).toHaveLength(0);
    const bundle = await read();
    expect(bundle.media.map((m) => m.id)).toEqual([id]);
    const target = new WarmDatabase(`photos-${crypto.randomUUID()}`);
    try {
      await expect(
        importBackup({ ...bundle, media: [] }, target),
      ).rejects.toThrow("照片");
      expect(await target.profiles.count()).toBe(0);
      await importBackup(bundle, target);
      expect((await target.capsules.toArray())[0].photoIds).toEqual([id]);
      expect(await target.media.count()).toBe(1);
    } finally {
      await target.delete();
    }
  });
  it("does not offer an incomplete backup if a referenced photo is unavailable", async () => {
    const { place } = await fixture();
    await db.places.update(place.id, { photoIds: ["missing"] });
    await expect(exportBackup(db)).rejects.toThrow("图片");
  });
  it("keeps conflicting originals and reconnects imported child records", async () => {
    const { map, place } = await fixture();
    const bundle = await readBackup(
      new File([await exportBackup(db)], "backup.zip"),
    );
    await db.maps.update(map.id, { title: "本机的新名称" });
    const preview = await previewBackup(bundle, db);
    expect(preview).toMatchObject({ imported: 2, duplicates: 1, conflicts: 2 });
    expect(await db.maps.count()).toBe(1);
    expect(await db.places.count()).toBe(1);
    expect(await confirmBackupImport(bundle, preview, db)).toEqual({
      status: "imported",
      summary: { imported: 2, duplicates: 1, conflicts: 2 },
    });
    expect((await db.maps.get(map.id))?.title).toBe("本机的新名称");
    const copy = await db.maps.filter((m) => m.id !== map.id).first();
    expect(copy?.title).toBe("一起探索");
    const children = await db.places.where("mapId").equals(copy!.id).toArray();
    expect(children[0].name).toBe(place.name);
  });
  it("requires a second confirmation when another connection changes the conflict without changing counts", async () => {
    const bundle = readLegacy({ lg_warm_profiles_v1: [
      { id: "one", name: "甲" },
      { id: "two", name: "乙" },
    ] });
    await importBackup(bundle, db);
    await db.profiles.update("one", { name: "原冲突对象" });
    const preview = await previewBackup(bundle, db);
    const other = new WarmDatabase(db.name);
    try {
      await other.transaction("rw", other.profiles, async () => {
        await other.profiles.update("one", { name: "甲" });
        await other.profiles.update("two", { name: "新冲突对象" });
      });
      const result = await confirmBackupImport(bundle, preview, db);
      expect(result.status).toBe("stale");
      expect(await db.profiles.count()).toBe(2);
      if (result.status !== "stale") throw new Error("Expected a refreshed preview");
      expect(result.preview).toMatchObject({ imported: 1, duplicates: 1, conflicts: 1 });
      expect(preview).toMatchObject({ imported: 1, duplicates: 1, conflicts: 1 });
      expect(result.preview.revision).not.toBe(preview.revision);
      const outcomes = await Promise.all([
        confirmBackupImport(bundle, result.preview, db),
        confirmBackupImport(bundle, result.preview, other),
      ]);
      expect(outcomes.map((value) => value.status).sort()).toEqual(["imported", "stale"]);
      // Both previews refer to the same conflicting original. A second confirmation
      // must never create another copy of a record already imported by this preview.
      expect(await db.profiles.count()).toBe(3);
    } finally {
      other.close();
    }
  });
  it.each([
    ["profiles", "avatarId", "头像"],
    ["maps", "coverId", "地图封面"],
  ] as const)("blocks a preview and import when %s media is missing", async (table, field, message) => {
    await fixture();
    const bundle = await readBackup(new File([await exportBackup(db)], "backup.zip"));
    bundle.records[table][0][field] = "missing";
    await expect(previewBackup(bundle, db)).rejects.toThrow(message);
    await expect(importBackup(bundle, db)).rejects.toThrow(message);
    expect(await db[table].count()).toBe(1);
  });
  it("rejects a broken ZIP without touching the database", async () => {
    await expect(readBackup(new File(["damaged"], "damaged.zip"))).rejects.toThrow();
    for (const table of db.tables) expect(await table.count()).toBe(0);
  });
  it("rejects path traversal before importing records", async () => {
    const bytes = zipSync({
      "../escape": strToU8("bad"),
      "manifest.json": strToU8("{}"),
    });
    await expect(
      readBackup(new File([new Uint8Array(bytes)], "bad.zip")),
    ).rejects.toThrow("路径");
    expect(await db.maps.count()).toBe(0);
  });
  it("reconnects both directions when an order conflicts with an otherwise identical place", async () => {
    const { place } = await fixture();
    const order = orderSchema.parse({
      ...newEntity(),
      title: "原心意",
      placeId: place.id,
    });
    await db.orders.add(order);
    await db.places.update(place.id, { orderId: order.id });
    const bundle = await readBackup(
      new File([await exportBackup(db)], "backup.zip"),
    );
    await db.orders.update(order.id, { title: "本机修改" });
    await importBackup(bundle, db);
    const copy = await db.orders.filter((o) => o.id !== order.id).first();
    const copiedPlace = await db.places.get(copy!.placeId);
    expect(copiedPlace!.id).not.toBe(place.id);
    expect(copiedPlace!.orderId).toBe(copy!.id);
    expect((await db.places.get(place.id))!.orderId).toBe(order.id);
  });
  it.each(["recommendation", "capsule", "both"])(
    "reconnects an unchanged order after a %s conflict without changing the originals",
    async (kind) => {
      const recommendation = recommendationSchema.parse({
        ...newEntity(),
        result: {
          summary: "原推荐",
          items: [{ name: "茶" }],
          healthTips: [],
          blessing: "",
        },
      });
      const capsule = capsuleSchema.parse({
        ...newEntity(),
        title: "旧标题",
        content: "留言",
        openDate: "2027-01-01",
        timeZone: "Asia/Shanghai",
      });
      const order = orderSchema.parse({
        ...newEntity(),
        title: "心意",
        recommendationId: recommendation.id,
        capsuleId: capsule.id,
      });
      await db.recommendations.add(recommendation);
      await db.capsules.add(capsule);
      await db.orders.add(order);
      const bundle = await readBackup(
        new File([await exportBackup(db)], "merge.zip"),
      );
      if (kind !== "capsule")
        await db.recommendations.update(recommendation.id, { city: "杭州" });
      if (kind !== "recommendation")
        await db.capsules.update(capsule.id, { title: "新标题" });
      const count = kind === "both" ? 3 : 2;
      expect(await importBackup(bundle, db)).toEqual({
        imported: count,
        conflicts: count,
        duplicates: 3 - count,
      });
      const copy = await db.orders.filter((row) => row.id !== order.id).first();
      expect(copy).toBeDefined();
      expect(await db.orders.get(order.id)).toEqual(order);
      expect((await db.recommendations.get(copy!.recommendationId))?.city).toBe(
        "",
      );
      expect((await db.capsules.get(copy!.capsuleId))?.title).toBe("旧标题");
      expect((await db.recommendations.get(recommendation.id))?.city).toBe(
        kind === "capsule" ? "" : "杭州",
      );
      expect((await db.capsules.get(capsule.id))?.title).toBe(
        kind === "recommendation" ? "旧标题" : "新标题",
      );
    },
  );
  it("rolls back earlier tables when a later import write exceeds quota", async () => {
    await fixture();
    const bundle = await readBackup(
      new File([await exportBackup(db)], "rollback.zip"),
    );
    const target = new WarmDatabase(`quota-${crypto.randomUUID()}`);
    try {
      target.places.hook("creating", () => {
        throw new DOMException("disk full", "QuotaExceededError");
      });
      await expect(importBackup(bundle, target)).rejects.toMatchObject({
        name: "QuotaExceededError",
      });
      for (const table of target.tables) expect(await table.count()).toBe(0);
    } finally {
      await target.delete();
    }
  });
  it("skips a second legacy import even when timestamps were absent", async () => {
    const input = {
      lg_warm_profiles_v1: [{ id: "old", name: "妈妈", city: "上海" }],
    };
    expect((await importBackup(readLegacy(input), db)).imported).toBe(1);
    expect((await importBackup(readLegacy(input), db)).duplicates).toBe(1);
    expect(() => readLegacy({ lg_warm_unknown_v1: [] })).toThrow();
  });
  it("fails atomically if a child references a missing map", async () => {
    const { map } = await fixture();
    const bundle = await readBackup(
      new File([await exportBackup(db)], "backup.zip"),
    );
    bundle.records.places[0].mapId = "missing";
    bundle.records.maps[0].title = "新副本";
    const before = await db.maps.count();
    await expect(importBackup(bundle, db)).rejects.toThrow("所属地图");
    expect(await db.maps.count()).toBe(before);
    expect((await db.maps.get(map.id))?.title).toBe("一起探索");
  });
  it("rejects ambiguous legacy IDs before committing or previewing a merge", async () => {
    const bundle = readLegacy({
      lg_warm_profiles_v1: [
        { id: "same", name: "甲" },
        { id: "same", name: "乙" },
      ],
    });
    await expect(previewBackup(bundle, db)).rejects.toThrow("重复记录");
    await expect(importBackup(bundle, db)).rejects.toThrow("重复记录");
    expect(await db.profiles.count()).toBe(0);
  });
  it("validates legacy data rather than silently dropping corrupted records", () => {
    const legacy = readLegacy({
      lg_warm_profiles_v1: JSON.stringify([
        { id: "old", name: "妈妈", city: "上海", createdAt: 1, updatedAt: 2 },
      ]),
      lg_warm_city_v1: "上海",
    });
    expect(legacy.records.profiles[0].name).toBe("妈妈");
    expect(legacy.settings?.city).toBe("上海");
    expect(() => readLegacy({ lg_warm_profiles_v1: "{broken" })).toThrow();
  });
});
