import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import type { Logger } from '@nestjs/common';
import type { Response } from 'express';
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '../../common/auth/permission-catalog';
import type { PermissionCheckService } from '../../common/auth/permission-check.service';
import { correlationIdOf } from '../../common/context/request-context';
import { AppException } from '../../common/errors/app-exception';
import { errorCodeOf, errorMessage } from '../../common/errors/describe-error';
import type { DrizzleDB } from '../../db/db.types';
import { Roles, Users } from '../../db/schema';
import { evidenceStorage } from './evidence-storage';
import type { UserId } from '../../db/ids';

export const exportNotFound = () => new AppException(404, 'EXPORT_NOT_FOUND', 'ไม่พบรายการดาวน์โหลด หรือลิงก์หมดอายุแล้ว');
export const exportExpired = () => new AppException(404, 'EXPORT_EXPIRED', 'ไฟล์หมดอายุแล้ว ให้ขอดาวน์โหลดใหม่');
export const exportNotReady = () => new AppException(404, 'EXPORT_NOT_READY', 'ไฟล์ยังไม่พร้อมดาวน์โหลด');

const UNREADABLE_MESSAGE = 'อ่านไฟล์ไม่ได้ในขณะนี้ ลองใหม่อีกครั้งภายหลัง';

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
  const absolutePath = evidenceStorage().absolute(row.filePath);
  const size = await fileSize(absolutePath).catch((error: unknown): never => {
    logger.error(`${label} ${row.id} stays Ready, its file cannot be read now (${row.filePath}): ${errorMessage(error)}`);
    throw new AppException(503, 'SERVICE_UNAVAILABLE', UNREADABLE_MESSAGE);
  });
  if (size !== null) return { absolutePath, fileName: row.fileName, size };
  logger.warn(`${label} ${row.id} is Ready but its file is gone (${row.filePath}), marking it Expired`);
  await markExpired();
  throw exportExpired();
}

async function fileSize(path: string): Promise<number | null> {
  try {
    const stat = await fs.stat(path);
    return stat.isFile() ? stat.size : null;
  } catch (error) {
    if (errorCodeOf(error) !== 'ENOENT') throw error;
    await fs.access(dirname(path));
    return null;
  }
}

export async function userHasLiveGrant(
  db: DrizzleDB,
  permissions: PermissionCheckService,
  userId: UserId,
  permission: PermissionCode,
): Promise<boolean> {
  const [user] = await db
    .select({ roleId: Users.RoleId, roleCode: Roles.Code })
    .from(Users)
    .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
    .where(and(eq(Users.Id, userId), eq(Users.Status, 1), eq(Users.IsDeleted, false)));
  if (!user) return false;
  const grants = await permissions.roleGrants(user.roleId, user.roleCode);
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
          const failure = err.status ?? err.statusCode ?? 404;
          const status = failure >= 500 ? 503 : failure;
          logger.warn(`${label} download failed with status ${status}: ${err.message}`);
          for (const name of ['Content-Disposition', 'ETag', 'Last-Modified', 'Accept-Ranges', 'Content-Length']) {
            res.removeHeader(name);
          }
          for (const [name, value] of Object.entries(err.headers ?? {})) res.setHeader(name, value);
          res.type('application/json');
          res.status(status).json({ statusCode: status, ...sendFailure(status), correlationId: correlationIdOf(res) });
        }
        resolve();
      },
    );
  });
}

function sendFailure(status: number): { code: string; message: string } {
  if (status === 416) return { code: 'RANGE_NOT_SATISFIABLE', message: 'ช่วงข้อมูลที่ขอไม่ถูกต้อง' };
  if (status === 503) return { code: 'SERVICE_UNAVAILABLE', message: UNREADABLE_MESSAGE };
  return { code: 'EXPORT_NOT_FOUND', message: 'ไม่พบไฟล์ หรือไฟล์หมดอายุแล้ว' };
}
