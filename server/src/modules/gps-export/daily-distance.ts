import { measureRoute, type RoutePoint, type RouteRules } from '../tracking/route-builder';
import { metersBetween, secondsBetween } from '../tracking/stale-start';
import { bangkokToday } from './gps-export-rules';
import { itemAt } from '../../common/validation/present';

export type DayDistance = {
  day: string;
  points: number;
  firstAt: Date;
  lastAt: Date;
  distanceM: number;
  approx: boolean;
};

export class DailyDistance {
  private readonly days: DayDistance[] = [];
  private dayPoints: RoutePoint[] = [];
  private day = '';
  private crossingM = 0;
  private last: RoutePoint | null = null;

  constructor(private readonly rules: RouteRules) {}

  add(point: RoutePoint): void {
    const day = bangkokToday(point.at);
    if (day !== this.day) {
      this.closeDay();
      this.day = day;
      this.crossingM = this.last && secondsBetween(this.last.at, point.at) <= this.rules.gapSeconds
        ? metersBetween(this.last, point)
        : 0;
    }
    this.dayPoints.push(point);
    this.last = point;
  }

  finish(): DayDistance[] {
    this.closeDay();
    return this.days;
  }

  private closeDay(): void {
    const points = this.dayPoints;
    if (points.length === 0) return;
    const route = measureRoute(points, this.rules);
    this.days.push({
      day: this.day,
      points: points.length,
      firstAt: itemAt(points, 0).at,
      lastAt: itemAt(points, points.length - 1).at,
      distanceM: route.distanceM + Math.round(this.crossingM),
      approx: route.approx,
    });
    this.dayPoints = [];
  }
}
