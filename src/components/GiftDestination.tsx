import { useState } from "react";
import { Heart, MapPin, Check } from "lucide-react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import type { Order, Recommendation } from "../domain";
import { db } from "../storage/db";
import { saveGift } from "../storage/gift";
import { Field, useAction, useNotice } from "./ui";

export function GiftDestination({ gift }: { gift: Recommendation }) {
  const maps = useLiveQuery(
    () => db.maps.filter((m) => m.deletedAt === null).toArray(),
    [],
    [],
  );
  const [mapId, setMapId] = useState("");
  const [placeId, setPlaceId] = useState("");
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<Order>();
  const savedPlace = useLiveQuery(
    () => saved?.placeId ? db.places.get(saved.placeId) : undefined,
    [saved?.placeId],
  );
  const { busy, run } = useAction();
  const notice = useNotice();
  const places = useLiveQuery(
    () =>
      mapId
        ? db.places
            .where("mapId")
            .equals(mapId)
            .filter((p) => p.deletedAt === null && !p.orderId)
            .toArray()
        : [],
    [mapId],
    [],
  );
  const mapUnavailable = Boolean(mapId && !maps.some((map) => map.id === mapId));
  const placeUnavailable = Boolean(placeId && !places.some((place) => place.id === placeId));

  if (saved)
    return (
      <div className="gift-destination">
        <strong>
          <Check size={18} /> 已保存到心意清单
        </strong>
        <Link className="text-link" to={`/orders/${saved.id}`}>
          查看这份心意
        </Link>
        {savedPlace && !savedPlace.deletedAt && (
          <Link className="text-link" to={`/maps/${savedPlace.mapId}`}>
            回到暖迹地图
          </Link>
        )}
      </div>
    );
  return (
    <section className="gift-destination" aria-label="安排这份心意">
      <strong>
        <MapPin size={18} /> 给这份心意留个地点
      </strong>
      {maps.length || mapId ? (
        <Field label="关联暖迹地图">
          <select
            value={mapId}
            disabled={busy}
            onChange={(e) => {
              setMapId(e.target.value);
              setPlaceId("");
            }}
          >
            <option value="">仅保存心意</option>
            {mapUnavailable && <option value={mapId} disabled>原地图不可用</option>}
            {maps.map((m) => (
              <option value={m.id} key={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <small>可直接保存心意，也可以先<Link to="/maps/new">创建暖迹地图</Link>。</small>
      )}
      {mapId && !mapUnavailable && (
        <>
          <Field label="选择心意地点">
            <select
              disabled={busy}
              value={placeId}
              onChange={(e) => setPlaceId(e.target.value)}
            >
              <option value="">手动添加地点</option>
              {placeUnavailable && <option value={placeId} disabled>原地点不可用</option>}
              {places.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                  {p.city ? " · " + p.city : ""}
                </option>
              ))}
            </select>
          </Field>
          {!places.length && <small>这张地图暂无可关联的地点，可手动添加。</small>}
          {!placeId && (
            <Field
              label="新地点名称"
              hint="新地点标为「想送」，无需定位或联网。"
            >
              <input
                maxLength={200}
                disabled={busy}
                placeholder="例如，常去的街角花店"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          )}
        </>
      )}
      {(mapUnavailable || placeUnavailable) && (
        <small role="status">原选择已变更，请重新选择地图或地点。</small>
      )}
      <button
        className="button primary"
        disabled={busy || mapUnavailable || placeUnavailable || Boolean(mapId && !placeId && !name.trim())}
        onClick={() =>
          void run(async () => {
            const destination = !mapId
              ? undefined
              : placeId
                ? { mapId, placeId }
                : { mapId, name };
            const order = await saveGift(gift, destination);
            setSaved(order);
            notice({
              text: order.placeId ? "心意与地点已一起保存" : "已保存到心意清单",
            });
          })
        }
      >
        <Heart size={17} />
        {mapId ? "保存心意与地点" : "保存到心意清单"}
      </button>
    </section>
  );
}
