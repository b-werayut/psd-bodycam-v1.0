import { Module } from '@nestjs/common';
import { AuditWriterService } from '../../common/audit/audit-writer.service';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { SettingsService } from '../../common/settings/settings.service';
import { AUTH_SETTINGS, type AuthSettings } from './auth-settings';
import { AZURE_AD_CONFIG, assertSomeLoginMethod, readAzureAdConfig, type AzureAdConfig } from './azure/azure-ad.config';
import { EntraTokenVerifier } from './azure/entra-token.verifier';
import { AuthController } from './auth.controller';
import { NotificationsWriterModule } from '../notifications/notifications-writer.module';
import { DeviceBindingController } from './device-binding/device-binding.controller';
import { DeviceBindingService } from './device-binding/device-binding.service';
import { PinAuthService } from './device-binding/pin-auth.service';
import { AuthCodeRequestsService } from './device-binding/auth-code-requests.service';
import { PasswordResetService } from './device-binding/password-reset.service';
import { ActivationService } from './device-binding/activation.service';
import { ActivationRequestPublisher } from './device-binding/activation-request.publisher';
import { SelfServiceController } from './device-binding/self-service.controller';
import { SelfServiceIdentityService } from './device-binding/self-service-identity.service';
import { AUTH_AUDIT, AuthService, type AuthAudit } from './auth.service';
import { TokensService } from './tokens.service';
import { UserDevicesController } from './user-devices.controller';
import { UserDevicesService } from './user-devices.service';

@Module({
  imports: [NotificationsWriterModule],
  controllers: [AuthController, UserDevicesController, DeviceBindingController, SelfServiceController],
  providers: [
    AuthService,
    TokensService,
    UserDevicesService,
    SelfServiceIdentityService,
    DeviceBindingService,
    PinAuthService,
    AuthCodeRequestsService,
    PasswordResetService,
    ActivationService,
    ActivationRequestPublisher,
    PermissionCheckService,
    {
      provide: AZURE_AD_CONFIG,
      useFactory: (): AzureAdConfig => {
        const config = readAzureAdConfig(process.env);
        assertSomeLoginMethod(config, process.env);
        return config;
      },
    },
    {
      provide: EntraTokenVerifier,
      inject: [AZURE_AD_CONFIG],
      useFactory: (config: AzureAdConfig) => new EntraTokenVerifier(config),
    },
    {
      provide: AUTH_SETTINGS,
      inject: [SettingsService],
      useFactory: (settings: SettingsService): AuthSettings => ({
        getLockoutPolicy: async () => ({
          maxFailed: await settings.getInt('auth.max-failed-logins'),
          lockMinutes: await settings.getInt('auth.lockout-minutes'),
        }),
      }),
    },
    {
      provide: AUTH_AUDIT,
      inject: [AuditWriterService],
      useFactory:
        (writer: AuditWriterService): AuthAudit =>
        (event) =>
          writer.write({
            action: event.action,
            result: event.result,
            resourceType: 'Users',
            resourceId: event.userId,
            userId: event.userId,
            actorUsername: event.username,
            actorRole: event.role ?? null,
            changes: event.changes ?? null,
          }),
    },
  ],
  exports: [TokensService, PermissionCheckService, UserDevicesService, AuthCodeRequestsService],
})
export class AuthModule {}
