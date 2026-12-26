import { describe, expect, it } from 'vitest';
import { daysUntil, describeDaysLeft, expiryStage, registrableDomain } from './expiry.js';

describe('expiryStage', () => {
  it('picks the tightest threshold crossed', () => {
    expect(expiryStage(30)).toBeNull();
    expect(expiryStage(14)).toBe(14);
    expect(expiryStage(8)).toBe(14);
    expect(expiryStage(7)).toBe(7);
    expect(expiryStage(1)).toBe(1);
    expect(expiryStage(-3)).toBe(1);
  });
});

describe('daysUntil and describeDaysLeft', () => {
  it('counts whole days', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(daysUntil('2026-01-11T12:00:00Z', now)).toBe(10);
    expect(daysUntil('2025-12-31T00:00:00Z', now)).toBe(-1);
    expect(describeDaysLeft(10)).toBe('in 10 days');
    expect(describeDaysLeft(1)).toBe('tomorrow');
    expect(describeDaysLeft(0)).toBe('today');
    expect(describeDaysLeft(-4)).toBe('4 days ago');
  });
});

describe('registrableDomain', () => {
  it('finds the registered name', () => {
    expect(registrableDomain('www.example.com')).toBe('example.com');
    expect(registrableDomain('example.com.')).toBe('example.com');
    expect(registrableDomain('shop.example.co.uk')).toBe('example.co.uk');
    expect(registrableDomain('a.b.shop.com.bd')).toBe('shop.com.bd');
  });
  it('gives up on addresses and bare names', () => {
    expect(registrableDomain('127.0.0.1')).toBeNull();
    expect(registrableDomain('localhost')).toBeNull();
    expect(registrableDomain('co.uk')).toBeNull();
    expect(registrableDomain('bad_name.com')).toBeNull();
  });
});
