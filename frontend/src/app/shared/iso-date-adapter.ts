import { Injectable } from '@angular/core';
import { NativeDateAdapter } from '@angular/material/core';

export function dateOnly(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

@Injectable()
export class IsoDateAdapter extends NativeDateAdapter {
  override parse(value: unknown): Date | null {
    if (!value) return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return this.invalid();
    const date = new Date(`${value}T00:00:00`);
    return dateOnly(date) === value ? date : this.invalid();
  }
  override toIso8601(date: Date): string {
    return dateOnly(date);
  }
  override format(date: Date, format: object | string): string {
    return format === 'input' ? dateOnly(date) : super.format(date, format);
  }
}
