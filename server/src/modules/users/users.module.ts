import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ActivationRequestsController } from './activation-requests.controller';
import { ActivationRequestsService } from './activation-requests.service';
import { EntraUserSyncService } from './entra-user-sync.service';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SESSION_REVOCATION_NOTIFIER, type SessionRevocationNotifier } from './session-revocation.notifier';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { SetupCodeService } from './setup-code/setup-code.service';
import { SetupPasswordController } from './setup-code/setup-password.controller';
import { SetupCodeRequestPublisher } from './setup-code/setup-code-request.publisher';
import { SetupCodeRequestService } from './setup-code/setup-code-request.service';
import { SetupCodeRequestsController } from './setup-code/setup-code-requests.controller';

@Module({
  imports: [AuthModule],
  controllers: [
    ActivationRequestsController,
    SetupCodeRequestsController,
    UsersController,
    RolesController,
    SetupPasswordController,
  ],
  providers: [
    UsersService,
    SetupCodeService,
    SetupCodeRequestService,
    SetupCodeRequestPublisher,
    ActivationRequestsService,
    RolesService,
    EntraUserSyncService,
    {
      provide: SESSION_REVOCATION_NOTIFIER,
      inject: [RealtimeGateway],
      useFactory: (gateway: RealtimeGateway): SessionRevocationNotifier => ({
        notify: (userId, payload) => gateway.revokeUserSessions(userId, payload),
      }),
    },
  ],
  exports: [UsersService],
})
export class UsersModule {}
