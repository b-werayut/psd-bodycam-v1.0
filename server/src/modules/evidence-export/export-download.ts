import { promises as fs } from 'node:fs';
import type { Logger } from '@nestjs/common';
import type { Response } from 'express';
import { and, eq } from 'drizzle-orm';
import type { PermissionCode, RoleCode } from '../../common/auth/permission-catalog';
import type { PermissionCheckService } from '../../common/auth/permission-check.service';
import { getCorrelationId } from '../../common/context/request-context';
import { AppException } from '../../common/errors/app-exception';
import type { DrizzleDB } from '../../db/db.types';
import { Roles, Users } from '../../db/schema';
import { evidenceStorage } from './evidence-storage';

export const exportNotFound = () => new AppException(404, 'EXPORT_NOT_FOUND', 'ไม่พบรายการดาวน์โหลด หรือลิงก์หมดอายุแล้ว');
export const exportExpired = () => new AppException(404, 'EXPORT_EXPIRED', 'ไฟล์หมดอายุแล้ว ให้ขอดาวน์โหลดใหม่');
export const exportNotReady = () => new AppException(404, 'EXPORT_NOT_READY', 'ไฟล์ยังไม่พร้อมดาวน์โหลด');

export type ReadyCandidate = {
  id: bigint;
  status: number;
  readyStatus: number;
  expiredStatus: number;
  filePath: string | null;
  fileName: string | null;
  expiresAt: Date | null;
};

export async function resolveReadyFile(
  row: ReadyCandidate,
  markExpired: () => Promise<void>,
  logger: Logger,
  label: string,
): Promise<{ absolutePath: string; fileName: string; size: number }> {
  if (row.status === row.expiredStatus) throw exportExpired();
  if (row.status !== row.readyStatus || !row.filePath || !row.fileName) throw exportNotReady();
  if (!row.expiresAt || row.expiresAt.getTime() <= Date.now()) throw exportExpired();
  try {
    const absolutePath = evidenceStorage().absolute(row.filePath);
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile()) throw new Error('not a file');
    return { absolutePath, fileName: row.fileName, size: stat.size };
  } catch {
    logger.warn(`${label} ${row.id} is Ready but its file is missing or unreadable (${row.filePath}), marking it Expired`);
    await markExpired();
    throw exportExpired();
  }
}

export async function userHasLiveGrant(
  db: DrizzleDB,
  permissions: PermissionCheckService,
  userId: bigint,
  permission: PermissionCode,
): Promise<boolean> {
  const [user] = await db
    .select({ roleId: Users.RoleId, roleCode: Roles.Code })
    .from(Users)
    .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
    .where(and(eq(Users.Id, userId), eq(Users.Status, 1), eq(Users.IsDeleted, false)));
  if (!user) return false;
  const grants = await permissions.roleGrants(user.roleId, user.roleCode as RoleCode);
  return grants.includes(permission);
}

export async function sendExportFile(
  res: Response,
  file: { absolutePath: string; fileName: string },
  contentType: string,
  logger: Logger,
  label: string,
): Promise<void> {
  res.attachment(file.fileName);
  await new Promise<void>((resolve) => {
    res.sendFile(
      file.absolutePath,
      {
        dotfiles: 'allow',
        cacheControl: false,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      },
      (err: (Error & { status?: number; statusCode?: number; headers?: Record<string, string> }) | undefined) => {
        if (err && !res.headersSent) {
          const status = err.status ?? err.statusCode ?? 404;
          logger.warn(`${label} download failed with status ${status}: ${err.message}`);
          for (const name of ['Content-Disposition', 'ETag', 'Last-Modified', 'Accept-Ranges', 'Content-Length']) {
            res.removeHeader(name);
          }
          for (const [name, value] of Object.entries(err.headers ?? {})) res.setHeader(name, value);
          res.type('application/json');
          res.status(status).json({
            statusCode: status,
            code: status === 416 ? 'RANGE_NOT_SATISFIABLE' : 'EXPORT_NOT_FOUND',
            message: status === 416 ? 'ช่วงข้อมูลที่ขอไม่ถูกต้อง' : 'ไม่พบไฟล์ หรือไฟล์หมดอายุแล้ว',
            correlationId: getCorrelationId() ?? (res.getHeader('X-Correlation-Id') as string | undefined) ?? 'unknown',
          });
        }
        resolve();
      },
    );
  });
}
