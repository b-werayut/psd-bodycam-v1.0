INSERT INTO "RolePermissions" ("RoleId", "PermissionId")
SELECT r."Id", p."Id" FROM "Roles" r JOIN "Permissions" p ON p."Code" = 'tracking:view'
WHERE r."Code" = 'TEAM_LEADER'
ON CONFLICT DO NOTHING;
