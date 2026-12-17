import { strToU8, strFromU8, zipSync, unzipSync } from "fflate";
import { z } from "zod";
import { type Table } from "dexie";
import {
  db,
  recordSchemas,
  type RecordTable,
  type WarmDatabase,
  currentTimeZone,
} from "./db";
import { sha256 } from "./media";
import { type MediaAsset, settingsSchema } from "../domain";

const references = [
  ["profileId", "profiles"],
  ["mapId", "maps"],
  ["placeId", "places"],
  ["orderId", "orders"],
  ["recommendationId", "recommendations"],
  ["capsuleId", "capsules"],
] as const;

type Records = Record<RecordTable, Record<string, unknown>[]>;
export interface ImportBundle {
  records: Records;
  media: MediaAsset[];
  settings?: {
    city?: string;
    theme?: "light" | "dark" | "system";
    timeZone?: string;
  };
  legacy: boolean;
}
export const tables = Object.keys(recordSchemas) as RecordTable[];
const emptyRecords = (): Records => ({
  profiles: [],
  maps: [],
  places: [],
  recommendations: [],
  orders: [],
  capsules: [],
});
const metaSchema = z.object({
  format: z.literal("warmsip-backup"),
  version: z.union([z.literal(1), z.literal(2)]),
  createdAt: z.string(),
  records: z.record(z.string(), z.array(z.unknown())),
  settings: z
    .object({
      city: z.string(),
      theme: z.enum(["light", "dark", "system"]),
      timeZone: z.string(),
    })
    .optional(),
  media: z
    .array(
      z.object({
        id: z.string().regex(/^[a-f0-9]{64}$/),
        path: z.string().regex(/^media\/[a-f0-9]{64}\.(jpg|png|webp)$/),
        mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
        sha256: z.string(),
        width: z.number().positive().max(2048),
        height: z.number().positive().max(2048),
        createdAt: z.number(),
      }),
    )
    .max(3000),
});
export async function exportBackup(
  database = db,
  mapId?: string,
): Promise<Blob> {
  const records = emptyRecords();
  let media: MediaAsset[] = [];
  let settings;
  await database.transaction("r", database.tables, async () => {
    for (const key of tables)
      records[key] = await (database[key] as Table).toArray();
    media = await database.media.toArray();
    settings = await database.settings.get("app");
  });
  if (mapId) {
    records.maps = records.maps.filter((x) => x.id === mapId);
    records.places = records.places.filter((x) => x.mapId === mapId);
    const profileIds = new Set(
      [...records.maps, ...records.places].map((x) => x.profileId),
    );
    records.profiles = records.profiles.filter((x) => profileIds.has(x.id));
    records.recommendations = [];
    records.orders = [];
    records.capsules = [];
    records.places = records.places.map((p) => ({ ...p, orderId: "" }));
  }
  const usedMedia = new Set(
    [
      ...records.profiles.map((p) => p.avatarId),
      ...records.maps.map((m) => m.coverId),
      ...records.places.flatMap((p) => p.photoIds as string[]),
      ...records.capsules.flatMap((c) => c.photoIds as string[]),
    ].filter(Boolean),
  );
  media = media.filter((m) => usedMedia.has(m.id));
  if (media.length !== usedMedia.size)
    throw new Error(
      "部分图片缺失，无法生成完整备份。请检查照片、头像和地图封面。",
    );
  const files: Record<string, Uint8Array> = {};
  const metadata = [];
  for (const m of media) {
    const data = new Uint8Array(await m.blob.arrayBuffer());
    const digest = await sha256(data);
    if (digest !== m.id) throw new Error("图片完整性校验失败，未生成备份");
    const ext =
      m.mime === "image/png" ? "png" : m.mime === "image/jpeg" ? "jpg" : "webp";
    const path = `media/${m.id}.${ext}`;
    files[path] = data;
    metadata.push({
      id: m.id,
      path,
      mime: m.mime,
      sha256: digest,
      width: m.width,
      height: m.height,
      createdAt: m.createdAt,
    });
  }
  const safe = settings ? settingsSchema.parse(settings) : undefined;
  files["manifest.json"] = strToU8(
    JSON.stringify({
      format: "warmsip-backup",
      version: 2,
      createdAt: new Date().toISOString(),
      records,
      media: metadata,
      settings: safe
        ? { city: safe.city, theme: safe.theme, timeZone: safe.timeZone }
        : undefined,
    }),
  );
  return new Blob([new Uint8Array(zipSync(files, { level: 3 }))], {
    type: "application/zip",
  });
}
export async function readBackup(file: File): Promise<ImportBundle> {
  if (file.size > 60 * 1024 * 1024)
    throw new Error("备份超过 60 MB，请拆分为单张地图导出");
  if (file.name.toLowerCase().endsWith(".json"))
    return readLegacy(JSON.parse(await file.text()));
  let total = 0;
  let count = 0;
  const entries = new Set<string>();
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (entries.has(entry.name)) throw new Error("备份包含重复文件");
      entries.add(entry.name);
      count++;
      total += entry.originalSize;
      if (
        count > 3001 ||
        entry.originalSize > 20 * 1024 * 1024 ||
        total > 200 * 1024 * 1024
      )
        throw new Error("备份解压大小超出限制");
      if (
        entry.name !== "manifest.json" &&
        !/^media\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(entry.name)
      )
        throw new Error("备份含有不允许的文件路径");
      return true;
    },
  });
  if (!files["manifest.json"]) throw new Error("缺少备份清单");
  const meta = metaSchema.parse(JSON.parse(strFromU8(files["manifest.json"])));
  const records = emptyRecords();
  for (const table of tables) {
    records[table] = (meta.records[table] ?? []).map((x) =>
      recordSchemas[table].parse(x),
    );
    const ids = records[table].map((x) => x.id);
    if (new Set(ids).size !== ids.length)
      throw new Error("备份包含重复记录 ID");
  }
  const media: MediaAsset[] = [];
  const mediaIds = new Set<string>();
  for (const m of meta.media) {
    if (mediaIds.has(m.id) || !m.path.startsWith(`media/${m.id}.`))
      throw new Error("备份图片清单重复或路径不匹配");
    mediaIds.add(m.id);
    const data = files[m.path];
    if (!data || (await sha256(data)) !== m.sha256 || m.id !== m.sha256)
      throw new Error("图片完整性校验失败");
    const valid =
      m.mime === "image/png"
        ? data[0] === 137 && data[1] === 80 && data[2] === 78
        : m.mime === "image/jpeg"
          ? data[0] === 255 && data[1] === 216
          : strFromU8(data.slice(0, 4)) === "RIFF" &&
            strFromU8(data.slice(8, 12)) === "WEBP";
    if (!valid) throw new Error("图片格式与备份清单不一致");
    if (
      m.mime === "image/png" &&
      (data.length < 45 ||
        strFromU8(data.slice(12, 16)) !== "IHDR" ||
        new DataView(data.buffer, data.byteOffset).getUint32(16) !== m.width ||
        new DataView(data.buffer, data.byteOffset).getUint32(20) !== m.height)
    )
      throw new Error("图片尺寸与备份清单不一致");
    const blob = new Blob([new Uint8Array(data)], { type: m.mime });
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob).catch(() => {
        throw new Error("备份图片无法解码");
      });
      const matches = bitmap.width === m.width && bitmap.height === m.height;
      bitmap.close();
      if (!matches) throw new Error("图片尺寸与备份清单不一致");
    }
    media.push({
      id: m.id,
      blob,
      mime: m.mime,
      size: data.length,
      width: m.width,
      height: m.height,
      createdAt: m.createdAt,
    });
  }
  return { records, media, settings: meta.settings, legacy: false };
}
function array(value: unknown): Record<string, unknown>[] {
  const v = typeof value === "string" ? JSON.parse(value) : value;
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error("旧备份记录必须是数组");
  return v;
}
export function readLegacy(input: unknown): ImportBundle {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("请选择旧存储键对应的 JSON 对象");
  const raw = input as Record<string, unknown>;
  if (
    ![
      "lg_warm_profiles_v1",
      "lg_warm_recs_v1",
      "lg_warm_orders_v1",
      "lg_warm_capsules_v1",
      "lg_warm_city_v1",
    ].some((k) => k in raw)
  )
    throw new Error("无法识别此 JSON 备份格式");
  const records = emptyRecords();
  const base = (r: Record<string, unknown>) => ({
    createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : 0,
    deletedAt: null,
    ...r,
  });
  records.profiles = array(raw.lg_warm_profiles_v1).map((r) =>
    recordSchemas.profiles.parse(base(r)),
  );
  records.recommendations = array(raw.lg_warm_recs_v1).map((r) =>
    recordSchemas.recommendations.parse({
      ...base(r),
      source: "legacy",
      budget: typeof r.budget === "number" ? r.budget : 0,
    }),
  );
  records.orders = array(raw.lg_warm_orders_v1).map((r) =>
    recordSchemas.orders.parse({
      ...base(r),
      title: r.title || `给 ${r.profileName || "TA"} 的心意`,
      status: r.status === "delivered" ? "completed" : "pending",
      expectDate:
        typeof r.expectTime === "string" ? r.expectTime.slice(0, 10) : "",
      note: [r.note, r.expectTime ? `原期望时间：${r.expectTime}` : ""]
        .filter(Boolean)
        .join("\n"),
    }),
  );
  records.capsules = array(raw.lg_warm_capsules_v1).map((r) =>
    recordSchemas.capsules.parse({
      ...base(r),
      timeZone: currentTimeZone(),
      openedAt: r.status === "opened" ? r.openedAt || r.createdAt || 1 : null,
    }),
  );
  const city =
    typeof raw.lg_warm_city_v1 === "string" ? raw.lg_warm_city_v1 : "";
  return { records, media: [], legacy: true, settings: { city } };
}
function comparable(value: Record<string, unknown>) {
  const clone = { ...value };
  delete clone.updatedAt;
  delete clone.lastViewedAt;
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(clone).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}
export async function previewBackup(
  bundle: ImportBundle,
  database: WarmDatabase = db,
) {
  const { summary, revision } = await mergeBackup(bundle, database, false);
  return { ...summary, revision };
}
export async function importBackup(
  bundle: ImportBundle,
  database: WarmDatabase = db,
) {
  return (await mergeBackup(bundle, database, true)).summary;
}

export async function confirmBackupImport(
  bundle: ImportBundle,
  preview: Awaited<ReturnType<typeof previewBackup>>,
  database: WarmDatabase = db,
) {
  const { summary, revision, stale } = await mergeBackup(
    bundle, database, true, preview.revision,
  );
  if (stale) return { status: "stale", preview: { ...summary, revision } } as const;
  return { status: "imported", summary } as const;
}
async function mergeBackup(
  bundle: ImportBundle,
  database: WarmDatabase,
  write: boolean,
  confirmedRevision?: string,
) {
  const remap = new Map<string, string>();
  const conflictTables = new Set<RecordTable>();
  const accepted = emptyRecords();
  let duplicates = 0;
  let conflicts = 0;
  const { revision, stale } = await database.transaction(write ? "rw" : "r", database.tables, async () => {
    // References may form cycles (place <-> order). Allocate all conflicting IDs
    // to a fixed point before deciding which records are duplicates.
    const existing = new Map<string, Record<string, unknown>>();
    const relevant = new Map<RecordTable, Set<string>>(
      tables.map((table) => [table, new Set<string>()]),
    );
    const mediaIds = new Set(bundle.media.map((asset) => asset.id));
    for (const table of tables) {
      const incoming = bundle.records[table];
      if (new Set(incoming.map((row) => row.id)).size !== incoming.length)
        throw new Error("备份包含重复记录 ID");
      for (const row of incoming) {
        relevant.get(table)!.add(String(row.id));
        for (const [field, parent] of references) {
          if (typeof row[field] === "string" && row[field])
            relevant.get(parent)!.add(row[field]);
        }
        for (const field of ["avatarId", "coverId"] as const) {
          if (typeof row[field] === "string" && row[field]) mediaIds.add(row[field]);
        }
        if (Array.isArray(row.photoIds)) {
          for (const id of row.photoIds) if (typeof id === "string") mediaIds.add(id);
        }
      }
    }
    for (const [table, wanted] of relevant) {
      const ids = [...wanted].sort();
      const rows = await (database[table] as Table).bulkGet(ids);
      rows.forEach((record, i) => {
        if (record) existing.set(`${table}:${ids[i]}`, record);
      });
    }
    const remapped = (original: Record<string, unknown>) => {
      const r = { ...original };
      for (const [field, parent] of references)
        if (r[field]) r[field] = remap.get(`${parent}:${r[field]}`) || r[field];
      return r;
    };
    let changed: boolean;
    do {
      changed = false;
      for (const table of tables) {
        for (const original of bundle.records[table]) {
          const key = `${table}:${original.id}`;
          const old = existing.get(key);
          if (
            old &&
            !remap.has(key) &&
            comparable(old) !== comparable(remapped(original))
          ) {
            remap.set(key, crypto.randomUUID());
            conflictTables.add(table);
            changed = true;
          }
        }
      }
    } while (changed);
    for (const table of tables) {
      for (const original of bundle.records[table]) {
        const r = remapped(original);
        const key = `${table}:${original.id}`;
        if (existing.has(key) && !remap.has(key)) {
          duplicates++;
          continue;
        }
        if (remap.has(key)) {
          r.id = remap.get(key);
          conflicts++;
        }
        accepted[table].push(recordSchemas[table].parse(r));
      }
    }
    const knownMapIds = new Set([
      ...[...relevant.get("maps")!].filter((id) => existing.has(`maps:${id}`)),
      ...accepted.maps.map((m) => m.id),
    ]);
    const foundMedia = await database.media.where("id").anyOf([...mediaIds]).primaryKeys();
    const existingMedia = new Set(foundMedia);
    const knownMedia = new Set([
      ...existingMedia,
      ...bundle.media.map((m) => m.id),
    ]);
    for (const p of accepted.places) {
      if (!knownMapIds.has(String(p.mapId)))
        throw new Error("地点缺少所属地图，未导入任何记录");
    }
    for (const row of [...accepted.places, ...accepted.capsules]) {
      for (const id of row.photoIds as string[])
        if (!knownMedia.has(id))
          throw new Error("备份缺少照片，未导入任何记录");
    }
    for (const p of accepted.profiles)
      if (p.avatarId && !knownMedia.has(String(p.avatarId)))
        throw new Error("备份缺少头像，未导入任何记录");
    for (const m of accepted.maps)
      if (m.coverId && !knownMedia.has(String(m.coverId)))
        throw new Error("备份缺少地图封面");
    const restoreSettings = Boolean(bundle.settings && !(await database.settings.get("app")));
    const conflictTableCounts = await Promise.all(
      [...conflictTables].sort().map(async (table) => [table, await database[table].count()]),
    );
    // Compare the relevant records and content-addressed media before allocating any writes.
    // Conflict copy IDs are intentionally excluded because they are generated on each attempt.
    const revision = JSON.stringify([
      [...existing].map(([key, value]) => [key, comparable(value)]),
      [...existingMedia].sort(),
      restoreSettings,
      conflictTableCounts,
    ]);
    const stale = confirmedRevision !== undefined && confirmedRevision !== revision;
    if (!write || stale) return { revision, stale };
    for (const table of tables)
      await (database[table] as Table).bulkAdd(accepted[table]);
    await database.media.bulkAdd(
      bundle.media.filter((m) => !existingMedia.has(m.id)),
    );
    if (restoreSettings)
      await database.settings.put(settingsSchema.parse(bundle.settings));
    return { revision, stale };
  });
  return {
    summary: {
      imported: tables.reduce((n, k) => n + accepted[k].length, 0),
      duplicates,
      conflicts,
    },
    revision,
    stale,
  };
}
