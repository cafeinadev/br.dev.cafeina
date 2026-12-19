import type { Page } from '@playwright/test';

export const WIDE_FALLBACK_FAMILY: string;

export function applyWideFallback(page: Page): Promise<string[]>;

export interface OverflowReport {
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
  brokenWords: string[];
  h1Clipped: boolean;
}

export function measureOverflow(page: Page): Promise<OverflowReport>;
