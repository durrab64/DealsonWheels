import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  READ_STATE_KEY,
  MAX_STORED_IDS,
  loadReadIds,
  saveReadIds,
  markRead,
  markAllRead,
  clearReadIds,
} from './notificationReadState';

describe('notificationReadState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns an empty set when nothing is stored', () => {
    expect(loadReadIds().size).toBe(0);
  });

  it('persists a single read event idempotently', () => {
    markRead('order-1:history:0');
    markRead('order-1:history:0');
    const stored = JSON.parse(localStorage.getItem(READ_STATE_KEY));
    expect(stored).toEqual(['order-1:history:0']);
    expect(loadReadIds().has('order-1:history:0')).toBe(true);
  });

  it('marks several ids as read', () => {
    markAllRead(['a', 'b', 'c']);
    expect([...loadReadIds()].sort()).toEqual(['a', 'b', 'c']);
  });

  it('tolerates corrupted JSON', () => {
    localStorage.setItem(READ_STATE_KEY, '{not json');
    expect(loadReadIds().size).toBe(0);
    // A later write repairs the value.
    markRead('x');
    expect(loadReadIds().has('x')).toBe(true);
  });

  it('tolerates non-array and mixed-type stored data', () => {
    localStorage.setItem(READ_STATE_KEY, JSON.stringify({ a: 1 }));
    expect(loadReadIds().size).toBe(0);

    localStorage.setItem(READ_STATE_KEY, JSON.stringify(['ok', 42, null, 'fine']));
    expect([...loadReadIds()].sort()).toEqual(['fine', 'ok']);
  });

  it('never stores notification content, only ids', () => {
    saveReadIds(new Set(['order-1:history:0']));
    const raw = localStorage.getItem(READ_STATE_KEY);
    expect(raw).toBe(JSON.stringify(['order-1:history:0']));
    expect(raw).not.toMatch(/Rs|customer|address|phone/i);
  });

  it('bounds stored ids', () => {
    const many = Array.from({ length: MAX_STORED_IDS + 50 }, (_, i) => `id-${i}`);
    saveReadIds(many);
    const stored = JSON.parse(localStorage.getItem(READ_STATE_KEY));
    expect(stored.length).toBe(MAX_STORED_IDS);
    // Newest entries kept.
    expect(stored[stored.length - 1]).toBe(`id-${MAX_STORED_IDS + 49}`);
  });

  it('clears the read state', () => {
    markRead('a');
    clearReadIds();
    expect(localStorage.getItem(READ_STATE_KEY)).toBeNull();
  });

  describe('storage failures', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('returns empty state when accessing localStorage throws', () => {
      const spy = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      expect(loadReadIds().size).toBe(0);
      expect(() => markRead('x')).not.toThrow();
      spy.mockRestore();
      // Nothing was persisted while storage was unavailable.
      expect(loadReadIds().size).toBe(0);
    });

    it('returns empty state when getItem throws', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
      });
      expect(loadReadIds().size).toBe(0);
    });

    it('does not throw when setItem throws', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });
      expect(() => markRead('x')).not.toThrow();
      expect(() => saveReadIds(new Set(['a', 'b']))).not.toThrow();
      expect(saveReadIds(['a'])).toBe(false);
    });
  });
});
