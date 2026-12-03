import { ContentItem, LatestNewContentState, ZoneType } from '../types';

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export function generateUniqueContentId(
  zone: ZoneType | string,
  now = Date.now()
): string {
  const safeZone = String(zone || 'content')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 8);
  return `item_${safeZone}_${now}_${rand}`.slice(0, 128);
}

export function normalizeLatestNewContent(raw: unknown): LatestNewContentState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.latestNewContentId === 'string' ? obj.latestNewContentId.trim() : '';
  if (!id || id.length > 128 || !VALID_ID_REGEX.test(id)) {
    return null;
  }

  const type =
    typeof obj.latestNewContentType === 'string' ? obj.latestNewContentType.trim().slice(0, 64) : '';
  const zone =
    typeof obj.latestNewContentZone === 'string' ? obj.latestNewContentZone.trim().slice(0, 64) : '';

  if (!type || !zone) {
    return null;
  }

  const createdAtRaw = obj.latestNewContentCreatedAt;
  const createdAt =
    typeof createdAtRaw === 'number' && Number.isFinite(createdAtRaw) && createdAtRaw >= 0
      ? Math.floor(createdAtRaw)
      : 0;

  const result: LatestNewContentState = {
    latestNewContentId: id,
    latestNewContentType: type,
    latestNewContentZone: zone,
    latestNewContentCreatedAt: createdAt,
  };

  if (typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0) {
    result.updatedAt = Math.floor(obj.updatedAt);
  }

  return result;
}

export function buildLatestNewContentState(
  item: Pick<ContentItem, 'id' | 'type' | 'zone' | 'createdAt'>
): LatestNewContentState {
  const now = Date.now();
  return {
    latestNewContentId: item.id,
    latestNewContentType: item.type,
    latestNewContentZone: item.zone,
    latestNewContentCreatedAt:
      typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
        ? Math.floor(item.createdAt)
        : now,
    updatedAt: now,
  };
}

export function getContentCalendarDayKey(
  timestampMs: number | null | undefined
): string | null {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return null;
  }
  try {
    // Múi giờ Việt Nam (UTC+7) đồng bộ cố định trên mọi thiết bị và trình duyệt
    const vnMs = timestampMs + 7 * 60 * 60 * 1000;
    return new Date(vnMs).toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

/**
 * Resolves the single globally valid latest-new content ID against currently visible items.
 */
export function resolveLatestNewContentId(
  items: Array<Pick<ContentItem, 'id'>>,
  latestState: LatestNewContentState | null | undefined
): string | null {
  if (!latestState || !latestState.latestNewContentId) {
    return null;
  }
  const targetId = latestState.latestNewContentId.trim();
  if (!targetId) return null;
  const exists = items.some((item) => item.id === targetId);
  return exists ? targetId : null;
}

/**
 * Resolves ALL content IDs inserted on the same calendar day as the latest inserted content
 * across all zones (Không gian ảo, Ứng dụng, Học liệu số, Thí nghiệm, Tiện ích, Hướng dẫn).
 * Automatically shifts when a newer item is inserted on a different day.
 */
export function resolveLatestNewContentIds(
  items: Array<Pick<ContentItem, 'id' | 'createdAt'>>,
  latestState: LatestNewContentState | null | undefined
): Set<string> {
  const result = new Set<string>();
  if (!latestState || !latestState.latestNewContentId) {
    return result;
  }
  const targetId = latestState.latestNewContentId.trim();
  if (!targetId) return result;

  const anchorItem = items.find((item) => item.id === targetId);
  const anchorTimestamp =
    anchorItem && typeof anchorItem.createdAt === 'number' && anchorItem.createdAt > 0
      ? anchorItem.createdAt
      : latestState.latestNewContentCreatedAt;

  const targetDayKey = getContentCalendarDayKey(anchorTimestamp);

  if (anchorItem) {
    result.add(anchorItem.id);
  }

  if (targetDayKey) {
    for (const item of items) {
      if (getContentCalendarDayKey(item.createdAt) === targetDayKey) {
        result.add(item.id);
      }
    }
  }

  return result;
}

export function findFallbackSameDayLatestContent(
  remainingItems: Array<Pick<ContentItem, 'id' | 'type' | 'zone' | 'createdAt'>>,
  deletedItemId: string,
  currentLatest: LatestNewContentState | null | undefined
): LatestNewContentState | null {
  if (!currentLatest || currentLatest.latestNewContentId !== deletedItemId) {
    return currentLatest || null;
  }
  const targetDayKey = getContentCalendarDayKey(currentLatest.latestNewContentCreatedAt);
  if (!targetDayKey) return null;

  const sameDayCandidates = remainingItems
    .filter(
      (item) =>
        item.id !== deletedItemId &&
        getContentCalendarDayKey(item.createdAt) === targetDayKey
    )
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (sameDayCandidates.length === 0) {
    return null;
  }
  return buildLatestNewContentState(sameDayCandidates[0]);
}

export function isItemLatestNew(
  itemId: string,
  activeLatestNewContent: ReadonlySet<string> | string[] | string | null | undefined
): boolean {
  if (!itemId || !activeLatestNewContent) return false;
  if (typeof activeLatestNewContent === 'string') {
    return itemId === activeLatestNewContent;
  }
  if (Array.isArray(activeLatestNewContent)) {
    return activeLatestNewContent.includes(itemId);
  }
  return activeLatestNewContent.has(itemId);
}
