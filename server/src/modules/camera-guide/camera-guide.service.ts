import { Inject, Injectable } from '@nestjs/common';
import { activeAccountAccess } from '../../common/auth/account-access';
import type { AuthUser } from '../../common/auth/auth-user';
import { deviceSessionActive } from '../../common/auth/device-session';
import { holdsPermission } from '../../common/auth/permission-catalog';
import { refreshTtlMs } from '../../common/config/refresh-ttl';
import { AppException } from '../../common/errors/app-exception';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { streamUrlKey } from '../streaming/url-seal';
import type { CameraGuideTicketDto } from './dto/camera-guide-ticket.dto';
import { guidePassOf, openGuidePass, sealGuidePass, type GuidePass, type GuidePassUse } from './guide-pass';

export const GUIDE_TICKET_TTL_MS = 60_000;

const phoneOnly = () => new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ใช้งานส่วนนี้');
const ticketInvalid = () =>
  new AppException(401, 'CAMERA_GUIDE_TICKET_INVALID', 'ลิงก์เปิดคู่มือใช้ไม่ได้หรือหมดอายุแล้ว เปิดคู่มือกล้องใหม่อีกครั้ง');
const notOpened = () => new AppException(401, 'UNAUTHORIZED', 'เปิดคู่มือกล้องจากเมนูในระบบก่อน');

@Injectable()
export class CameraGuideService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  webCookie(user: AuthUser): string {
    return sealCookie(guidePassOf(user));
  }

  phoneTicket(user: AuthUser): CameraGuideTicketDto {
    const pass = guidePassOf(user);
    if (!pass.device) throw phoneOnly();
    const ticket = sealGuidePass('ticket', pass, GUIDE_TICKET_TTL_MS, streamUrlKey());
    return { url: `/api/camera-guide/open?ticket=${ticket}`, expiresIn: GUIDE_TICKET_TTL_MS / 1000 };
  }

  async phoneCookie(ticket: string | undefined): Promise<string> {
    const pass = await this.validPass('ticket', ticket);
    if (!pass) throw ticketInvalid();
    return sealCookie(pass);
  }

  async assertOpened(cookie: string | undefined): Promise<void> {
    if (!(await this.validPass('cookie', cookie))) throw notOpened();
  }

  private async validPass(use: GuidePassUse, sealed = ''): Promise<GuidePass | null> {
    const pass = openGuidePass(use, sealed, streamUrlKey());
    return pass && (await this.mayRead(pass)) ? pass : null;
  }

  private async mayRead({ userId, device }: GuidePass): Promise<boolean> {
    const account = await activeAccountAccess(this.db, userId);
    if (!account || !holdsPermission(account, 'devices:read')) return false;
    return device === null || deviceSessionActive(this.db, userId, device.id, device.sessionVersion);
  }
}

function sealCookie(pass: GuidePass): string {
  return sealGuidePass('cookie', pass, refreshTtlMs(process.env, false), streamUrlKey());
}
