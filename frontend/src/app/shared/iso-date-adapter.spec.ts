import { TestBed } from '@angular/core/testing';
import { dateOnly, IsoDateAdapter } from './iso-date-adapter';

describe('Calendar dates', () => {
  let adapter: IsoDateAdapter;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [IsoDateAdapter] });
    adapter = TestBed.inject(IsoDateAdapter);
  });
  it('round-trips a calendar selection without converting it to UTC', () => {
    const date = new Date(2028, 1, 29);
    expect(dateOnly(date)).toBe('2028-02-29');
    expect(adapter.format(date, 'input')).toBe('2028-02-29');
    expect(adapter.toIso8601(date)).toBe('2028-02-29');
    expect(adapter.parse('2028-02-29')).toEqual(date);
  });
  it('rejects invalid and ambiguous typed dates instead of silently shifting them', () => {
    for (const input of ['2027-02-29', '2026-04-31', '2026-13-01', '12/01/2026']) {
      expect(adapter.isValid(adapter.parse(input)!)).toBe(false);
    }
    expect(adapter.parse('')).toBeNull();
    expect(dateOnly(new Date('invalid'))).toBe('');
  });
});
