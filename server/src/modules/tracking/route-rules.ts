import type { SettingsService } from '../../common/settings/settings.service';
import { fixMaxAgeSeconds } from './fix-freshness';
import type { RouteRules } from './route-builder';

export async function loadFixActiveSeconds(settings: SettingsService): Promise<number> {
  return fixMaxAgeSeconds(
    await settings.getInt('status.unknown-after-seconds'),
    await settings.getInt('gps.poll-interval-seconds'),
  );
}

export async function loadRouteRules(settings: SettingsService): Promise<RouteRules> {
  return {
    stopRadiusM: await settings.getInt('tracking.stop-radius-meters'),
    stopMinMinutes: await settings.getInt('tracking.stop-min-minutes'),
    gapSeconds: await loadFixActiveSeconds(settings),
  };
}
