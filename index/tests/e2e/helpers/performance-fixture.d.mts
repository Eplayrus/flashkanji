import type { Page } from "@playwright/test";

export interface NavigationMeasurement {
  timedOut?: boolean;
  paintMs: number;
  hashMs: number;
  shellMs: number;
  interactiveMs: number;
  maxTaskMs: number;
  renders: number;
  frames: number;
  requests: string[];
  calls: Record<string, number>;
  functions: Record<string, { count: number; ms: number }>;
  tasks: Array<{ start: number; ms: number }>;
}
export interface PerformanceFixture { progress: Record<string, unknown>; changelogVersion: string }
export function fullDictionaryCardCount(): number;
export function performanceProgress(size?: "fresh" | "medium" | "power"): PerformanceFixture;
export function installPerformanceProbe(fixture: PerformanceFixture): void;
export function measureHome(page: Page): Promise<NavigationMeasurement>;
