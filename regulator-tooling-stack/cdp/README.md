# cdp

Environment that CDP gives every service, shared by the services in `compose.yml` through `env_file`:

- `aws.env`: region and dummy credentials for the AWS SDKs. floci accepts any credentials.
- `dotnet-service.env`: the .NET services' CDP settings, pointing their AWS endpoints at floci.

Both are verbatim copies of [epr-local-environment's `compose/cdp/`](https://github.com/DEFRA/epr-local-environment/tree/286178f6d92979490da4f7f5ba120aa96ba76906/compose/cdp). Settings for one service go in its `environment:` in `compose.yml`, not here.
