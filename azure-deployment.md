# Azure Cloud Deployment Plan

## Recommended architecture

Deploy the React frontend and Node.js API together on **Azure App Service
(Linux, Node.js 22 LTS)**. The Express server serves the Vite production build,
so a separate frontend host is not required. Store application data and
uploaded shop logos in **Azure Database for MySQL Flexible Server**.

The portals remain separate paths on the same HTTPS domain:

- `https://<your-domain>/superadmin/login`
- `https://<your-domain>/shop-admin/login`

## Deployment plan

### 1. Prepare the app for App Service

- The app now listens on `0.0.0.0` and prefers Azure's assigned `PORT`, while
  retaining `API_PORT` and 3001 as local fallbacks.
- The `/healthz` endpoint returns HTTP 200 after database initialization and
  superadmin bootstrap complete.
- Production startup uses the existing `npm start` script.

### 2. Create Azure resources

- Create an App Service plan and Linux Web App in the chosen Azure region.
- Create a MySQL Flexible Server and the `shopmanager` database.
- Prefer private connectivity between App Service and MySQL using VNet
  integration. Do not expose MySQL publicly unless there is a deliberate,
  secured networking requirement.
- Configure HTTPS and, if needed, a custom domain. Consider a staging slot
  only if the selected App Service plan supports slots and its added cost is
  acceptable.

### 3. Configure secrets and settings

- In **App Service Configuration**, set `NODE_ENV=production`,
  `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`,
  `MYSQL_DATABASE`, `SUPERADMIN_USERNAME`, and a strong initial
  `SUPERADMIN_PASSWORD`. Set `METAL_RATES_URL` and `METAL_RATES_API_KEY` only
  if required by the chosen provider. Do not put production secrets in the
  repository or workflow files.
- Use a dedicated MySQL application account, not `root`. The app creates tables
  at startup and allows custom attributes to add or drop columns, so its
  required database permissions need special review. Back up the database
  before schema changes.
- Keep `.env` for local development. Azure App Service settings supply the
  production environment values.

### 4. Add the GitHub Actions pipeline

- The repository includes
  [`.github/workflows/azure-deploy.yml`](./.github/workflows/azure-deploy.yml).
  Pull requests targeting `main` install dependencies, run `npm test`, and run
  `npm run build`.
- Merges to `main` repeat those checks, package the runtime dependencies and
  built app, deploy directly to App Service, and verify `/healthz`.
- Configure these GitHub repository **Variables**: `AZURE_CLIENT_ID`,
  `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, and
  `AZURE_WEBAPP_NAME`.
- Configure an Azure federated identity credential for this GitHub repository
  and the `main` branch, then assign its identity the least-privilege role
  required to deploy the Web App. The workflow uses **OIDC**; it does not need
  a publish profile or long-lived Azure client secret.
- The workflow deploys directly to production to avoid the additional cost of
  a deployment slot. Add a staging slot and post-deployment swap only if the
  App Service plan supports slots and the extra cost is acceptable. Direct
  deployment may briefly restart the app and does not provide a slot-based
  rollback.

### 5. Verify before production use

- Test both login portals, shop isolation, customer/product imports, invoices,
  payments, logo uploads, and custom-attribute add/delete against Azure MySQL.
- Confirm `Secure` session cookies work over HTTPS.
- Configure Azure monitoring and alerts, automatic database backups, and test
  restoring a backup. Review application logs after deployment.

## Risks and prerequisites

- Configure App Service's Always On setting for a 24/7 service.
- Custom-attribute deletion permanently drops a database column and its data.
  Define a backup and approval process before enabling it in production.
- Confirm database permissions, MySQL connectivity, and backup restoration
  before switching production traffic.
- If using the App Service platform health-check feature, set its path to
  `/healthz`.

## Existing project commands

The current scripts are in [`package.json`](./package.json):

- `npm test` — run the automated tests.
- `npm run build` — type-check and build the frontend.
- `npm start` — start the production server.

Local setup and application behavior are described in [`README.md`](./README.md).
