# AWS Deployment Plan

## Recommended architecture

Deploy the React frontend and Node.js API together using **AWS Elastic
Beanstalk on a supported Linux Node.js LTS platform**. The Express server serves
the Vite production build, so a separate frontend host is not required. Store
application data and uploaded shop logos in **Amazon RDS for MySQL**.

Run the production Elastic Beanstalk environment behind an Application Load
Balancer (ALB), with HTTPS provided by AWS Certificate Manager (ACM). Keep
application instances and RDS in private subnets where practical. Use Amazon
Route 53 if hosting a custom domain.

The portals remain separate paths on the same HTTPS domain:

- `https://<your-domain>/superadmin/login`
- `https://<your-domain>/shop-admin/login`

## Deployment plan

### 1. Prepare the app for Elastic Beanstalk

- Update the server to listen on `0.0.0.0` and use the platform-provided
  `PORT`, retaining the current port as a local fallback. The current server
  binds to `127.0.0.1` on a fixed port, which must change for cloud hosting.
- Add a lightweight health endpoint for Elastic Beanstalk and deployment smoke
  checks.
- Ensure production startup serves the built app using the existing
  `npm start` script.

### 2. Create AWS resources

- Create an Elastic Beanstalk application and separate staging and production
  environments in the chosen AWS region.
- Create an RDS for MySQL instance and the `shopmanager` database in the same
  VPC. Keep RDS private and allow MySQL traffic only from the application
  instances' security group.
- Use an ALB for production traffic, configure an ACM certificate, and
  optionally connect a Route 53 domain.
- If application instances run in private subnets, plan outbound access for
  required external services such as the metal-rate provider. A NAT Gateway or
  suitable VPC endpoints may add cost; include networking costs in the estimate.

### 3. Configure application settings and secrets

- Configure `NODE_ENV=production`, MySQL host/port/database/user, and the
  initial superadmin credentials for the production environment.
- Store database credentials and other secrets in **AWS Secrets Manager** or
  **Systems Manager Parameter Store**. Grant the Elastic Beanstalk instance
  role access only to the required secret values; use a startup integration or
  another secure mechanism to provide them to the app.
- Use a dedicated MySQL application account, not `root`. The app creates tables
  at startup and allows custom attributes to add or drop columns, so its
  required database permissions need special review. Back up the database
  before schema changes.
- Keep `.env` for local development. Do not commit secrets or put them in the
  GitHub Actions workflow.

### 4. Add the GitHub Actions pipeline

- On pull requests, install dependencies from the lockfile, run `npm test`, and
  run `npm run build`.
- On merges to the deployment branch (for example, `main`), repeat validation,
  package the production app, upload the deployment bundle to S3, create an
  Elastic Beanstalk application version, and deploy it to staging.
- Run a smoke check against staging. After it passes, promote the release by
  swapping the Elastic Beanstalk environment CNAMEs or using an equivalent
  controlled production rollout.
- Authenticate GitHub Actions to AWS using **OIDC** and a narrowly scoped IAM
  role. Restrict the role trust policy to the expected GitHub repository and
  branch or deployment environment. Avoid long-lived AWS access keys.

### 5. Verify before production use

- Test both login portals, shop isolation, customer/product imports, invoices,
  payments, logo uploads, and custom-attribute add/delete against RDS.
- Confirm `Secure` session cookies work through the HTTPS load balancer.
- Configure CloudWatch logs, metrics, and alarms; enable RDS automated backups
  and point-in-time recovery; and test restoring a backup.
- Verify staging-to-production promotion and rollback before switching
  production traffic.

## Risks and prerequisites

- The current server's loopback-only binding is the main cloud deployment
  blocker.
- Custom-attribute deletion permanently drops a database column and its data.
  Define a backup and approval process before enabling it in production.
- Private subnet egress, NAT Gateway charges, RDS sizing, and load-balancer
  costs should be reviewed against expected traffic and budget.
- Confirm database permissions, network rules, and backup restoration before
  production launch.

## Existing project commands

The current scripts are in [`package.json`](./package.json):

- `npm test` — run the automated tests.
- `npm run build` — type-check and build the frontend.
- `npm start` — start the production server.

Local setup and application behavior are described in [`README.md`](./README.md).
