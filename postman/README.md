# Foundation API checks

The authoritative OpenAPI document is [openapi.json](../backend/src/main/resources/static/api/v1/openapi.json), served at `/api/v1/openapi.json`. This collection checks the real implementation through Nginx; it is not a mock.

```powershell
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/foundation -f warning
postman environment lint postman/environments/local.environment.yaml
postman collection run postman/collections/foundation -e postman/environments/local.environment.yaml --no-report-events
```

No API key, cloud workspace, publication or account is needed. `--env-var base_url=http://localhost:18080` overrides the target for an isolated stack. The smoke script saves console assertions and the exit status in local ignored artifacts; CI uploads those logs. CLI 1.75's optional `--output` YAML reporting requires sign-in and is deliberately omitted. Extend this contract and the saved assertions when business modules ship; do not describe unimplemented features as callable endpoints.

Postman CLI 1.75 requires a real bound `workspace.id` for workspace lint, and governance lint requires sign-in. Neither is configured here. Collection/environment lint and OpenAPI syntax lint are the local/CI checks; no placeholder workspace ID is committed.
