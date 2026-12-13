import { describe, it, expect } from 'vitest';
import {
  normalizeLocation,
  isConfigActive,
  checkCoverage,
  parsePKRInput,
  validateDraft,
  toConfigPayload,
} from './deliveryConfig';

const activeConfig = () => ({
  schema: 'dealsonwheels.delivery-config',
  version: 1,
  active: true,
  currency: 'PKR',
  feeMinor: 15000,
  coverage: {
    mode: 'allowlist',
    cities: [
      { city: 'Lahore', areas: ['Gulberg', 'DHA'] },
      { city: 'Karachi', areas: [] },
    ],
  },
});

describe('normalizeLocation', () => {
  it('trims, lowercases and collapses whitespace', () => {
    expect(normalizeLocation('  Gul   berg ')).toBe('gul berg');
    expect(normalizeLocation('LAHORE')).toBe('lahore');
  });

  it('returns an empty string for non-strings', () => {
    expect(normalizeLocation(null)).toBe('');
    expect(normalizeLocation(42)).toBe('');
  });
});

describe('isConfigActive', () => {
  it('accepts a valid active configuration', () => {
    expect(isConfigActive(activeConfig())).toBe(true);
  });

  it('rejects missing, inactive, malformed or empty configurations', () => {
    expect(isConfigActive(null)).toBe(false);
    expect(isConfigActive({ ...activeConfig(), active: false })).toBe(false);
    expect(isConfigActive({ ...activeConfig(), feeMinor: -1 })).toBe(false);
    expect(isConfigActive({ ...activeConfig(), feeMinor: 10.5 })).toBe(false);
    expect(isConfigActive({ ...activeConfig(), currency: 'USD' })).toBe(false);
    expect(isConfigActive({ ...activeConfig(), coverage: { mode: 'allowlist', cities: [] } })).toBe(false);
  });

  it('rejects an active zero fee (free delivery was not approved)', () => {
    expect(isConfigActive({ ...activeConfig(), feeMinor: 0 })).toBe(false);
  });
});

describe('checkCoverage', () => {
  it('reports when delivery is not configured', () => {
    expect(checkCoverage(null, 'Lahore', 'Gulberg').supported).toBe(false);
  });

  it('requires a city', () => {
    expect(checkCoverage(activeConfig(), '', '').supported).toBe(false);
  });

  it('rejects unsupported cities', () => {
    expect(checkCoverage(activeConfig(), 'Multan', 'X').supported).toBe(false);
  });

  it('supports a whole city with an empty area list', () => {
    expect(checkCoverage(activeConfig(), 'Karachi', 'Anywhere')).toEqual({
      supported: true,
      reason: null,
    });
  });

  it('matches supported areas case- and whitespace-insensitively', () => {
    expect(checkCoverage(activeConfig(), '  lahore ', ' GULBERG ').supported).toBe(true);
  });

  it('rejects unsupported areas and missing areas', () => {
    expect(checkCoverage(activeConfig(), 'Lahore', 'Clifton').supported).toBe(false);
    expect(checkCoverage(activeConfig(), 'Lahore', '').supported).toBe(false);
  });
});

describe('parsePKRInput', () => {
  it('parses whole and decimal amounts to paisa', () => {
    expect(parsePKRInput('250')).toEqual({ ok: true, minor: 25000 });
    expect(parsePKRInput('250.5')).toEqual({ ok: true, minor: 25050 });
    expect(parsePKRInput('250.05')).toEqual({ ok: true, minor: 25005 });
    expect(parsePKRInput('0')).toEqual({ ok: true, minor: 0 });
  });

  it('rejects invalid input', () => {
    for (const bad of ['', '  ', '-1', '1.234', 'abc', '1,000', '.5', '5.']) {
      expect(parsePKRInput(bad).ok, bad).toBe(false);
    }
  });
});

describe('validateDraft', () => {
  const goodDraft = () => ({
    active: true,
    feeInput: '250',
    cities: [{ city: 'Lahore', areas: ['Gulberg'] }],
  });

  it('accepts a valid active draft', () => {
    expect(validateDraft(goodDraft())).toEqual([]);
  });

  it('requires a fee and a city when activating', () => {
    const errors = validateDraft({ active: true, feeInput: '', cities: [] });
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects a zero fee when activating', () => {
    const errors = validateDraft({ ...goodDraft(), feeInput: '0' });
    expect(errors.some((e) => /greater than zero/i.test(e))).toBe(true);
  });

  it('allows an inactive draft without fee or cities', () => {
    expect(validateDraft({ active: false, feeInput: '', cities: [] })).toEqual([]);
  });

  it('rejects empty, duplicate cities and duplicate/empty areas', () => {
    const errors = validateDraft({
      active: false,
      feeInput: '',
      cities: [
        { city: 'Lahore', areas: ['Gulberg', ' gulberg '] },
        { city: ' lahore ', areas: [''] },
        { city: '', areas: [] },
      ],
    });
    expect(errors.some((e) => /Duplicate city/i.test(e))).toBe(true);
    expect(errors.some((e) => /Duplicate area/i.test(e))).toBe(true);
    expect(errors.some((e) => /Empty area/i.test(e))).toBe(true);
    expect(errors.some((e) => /empty/i.test(e))).toBe(true);
  });
});

describe('toConfigPayload', () => {
  it('builds an active payload with integer paisa', () => {
    const payload = toConfigPayload(
      { active: true, feeInput: '250.5', cities: [{ city: ' Lahore ', areas: [' Gulberg ', ''] }] },
      'admin-1'
    );
    expect(payload).toMatchObject({
      schema: 'dealsonwheels.delivery-config',
      version: 1,
      active: true,
      currency: 'PKR',
      feeMinor: 25050,
      updatedBy: 'admin-1',
      coverage: { mode: 'allowlist', cities: [{ city: 'Lahore', areas: ['Gulberg'] }] },
    });
  });

  it('omits an invalid fee from an inactive draft', () => {
    const payload = toConfigPayload(
      { active: false, feeInput: 'not-a-number', cities: [] },
      'admin-1'
    );
    expect(payload.active).toBe(false);
    expect('feeMinor' in payload).toBe(false);
  });

  it('never emits a zero fee', () => {
    expect('feeMinor' in toConfigPayload({ active: true, feeInput: '0', cities: [] }, 'a')).toBe(false);
    expect('feeMinor' in toConfigPayload({ active: false, feeInput: '0', cities: [] }, 'a')).toBe(false);
  });
});
