import {
  newEntity,
  orderSchema,
  placeSchema,
  snapshot,
  type Recommendation,
} from "../domain";
import { db, type WarmDatabase } from "./db";

export type GiftDestination = { mapId: string } & (
  | { placeId: string }
  | { name: string }
);

export async function saveGift(
  gift: Recommendation,
  destination?: GiftDestination,
  database: WarmDatabase = db,
) {
  const { recommendations, maps, places, orders } = database;
  return database.transaction(
    "rw",
    [recommendations, maps, places, orders],
    async () => {
      const source = await recommendations.get(gift.id);
      if (!source || source.deletedAt !== null)
        throw new Error("推荐已移入回收站，请重新选礼");
      const previous = await orders.where("profileId").equals(source.profileId)
        .filter((order) =>
          order.deletedAt === null && order.source === "gift" && order.recommendationId === source.id,
        ).first();
      if (previous) return previous;
      const entity = newEntity();
      let place;
      if (destination) {
        const map = await maps.get(destination.mapId);
        if (!map || map.deletedAt !== null)
          throw new Error("地图不可用，请重新选择");
        if ("placeId" in destination) {
          place = await places.get(destination.placeId);
          if (
            !place ||
            place.deletedAt !== null ||
            place.mapId !== map.id ||
            place.orderId
          )
            throw new Error("地点已变更或已关联心意，请重新选择");
          await places.update(place.id, {
            orderId: entity.id,
            updatedAt: entity.updatedAt,
          });
        } else {
          place = placeSchema.parse({
            ...newEntity(),
            mapId: map.id,
            name: destination.name,
            city: gift.city || map.city,
            profileId: gift.profileId,
            status: "toGift",
            orderId: entity.id,
          });
          await places.add(place);
        }
      }
      const order = orderSchema.parse({
        ...entity,
        title: `给 ${gift.profileName} 的${gift.kind === "box" ? "惊喜" : "心意"}`,
        profileId: gift.profileId,
        profileName: gift.profileName,
        items: gift.result.items,
        budget: gift.budget,
        blessing: gift.result.blessing,
        source: "gift",
        recommendationId: gift.id,
        status: "pending",
        placeId: place?.id ?? "",
        placeSnapshot: place ? snapshot(place) : null,
      });
      await orders.add(order);
      return order;
    },
  );
}
