# Deploy runbook (Cloud Run + Postgres on a GCE VM)

Step-by-step, run by hand by the owner. Agents never run these commands.

Target: the Django API as a Cloud Run service in `us-central1` (scale to zero, at most 1 instance), Postgres 17 on an
existing GCE VM reached over its internal IP through Direct VPC egress. Later a Google Cloud load balancer routes
`https://<domain>/api/*` to this service and everything else to the Flutter web container.

Placeholders used below (replace them everywhere):

| Placeholder | Meaning |
| :--- | :--- |
| `<project-id>` / `<project-number>` | GCP project (`gcloud projects describe <project-id> --format 'value(projectNumber)'`) |
| `<network>` / `<subnet>` | VPC network and a subnet in `us-central1` (the VM's subnet works; Direct VPC egress needs a /26 or larger) |
| `<subnet-range>` | That subnet's primary range, e.g. `10.128.0.0/20` (`gcloud compute networks subnets describe <subnet> --region us-central1 --format 'value(ipCidrRange)'`) |
| `<vm>` / `<zone>` / `<vm-internal-ip>` | The Postgres VM |
| `<domain>` | The public domain the load balancer will serve |
| `<your-gmail>` | The Google account allowed to log in |
| `<bucket>` | The Cloud Storage bucket for uploaded files (photos), in `us-central1` |

Every command below uses this repo's own gcloud config (personal account, `.config/gcloud`), never `~/.config/gcloud`.
Set it up once with `scripts/gcloud-setup.sh <project-id>`, then export it in the shell you run this runbook from
(the `Makefile` exports it for `make deploy`):

```bash
export CLOUDSDK_CONFIG="$PWD/.config/gcloud"
export PROJECT_ID=<project-id> REGION=us-central1 SERVICE=xzapp-api REPOSITORY=xzapp
export IMAGE=$REGION-docker.pkg.dev/$PROJECT_ID/$REPOSITORY/$SERVICE:$(git rev-parse --short HEAD)
gcloud config set project $PROJECT_ID
```

## 0. Back up the local database first
Before anything else, and before every `make migrate` on the local Docker stack (the new migrations drop
`MOB.reviewed_at` and the `UserSettings` table):

```bash
docker compose up -d postgres
mkdir -p ~/backups
docker compose exec -T postgres pg_dump -U postgres -d xzapp -Fc > ~/backups/xzapp-$(date +%Y%m%d-%H%M).dump
```

## 1. One-time project setup
```bash
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com compute.googleapis.com

gcloud artifacts repositories create $REPOSITORY --repository-format docker --location $REGION

# Runtime identity of the service (and of the management job)
gcloud iam service-accounts create xzapp-api --display-name "xzapp API (Cloud Run)"
export RUN_SA=xzapp-api@$PROJECT_ID.iam.gserviceaccount.com
```

## 2. Google sign-in client ids
Google Cloud console > APIs & Services > Credentials > Create credentials > OAuth client ID (configure the consent
screen first, External, add yourself as a test user):
- Web application: authorized JavaScript origins `https://<domain>` and `http://localhost:<port>` for Flutter web dev.
- Android: package `com.rdxz2.xzapp` (check `applicationId` in the Flutter app) and the SHA-1 of each signing key
  (debug and release, `keytool -list -v -keystore <keystore>`).
- iOS: the app's bundle id.

`GOOGLE_OAUTH_CLIENT_IDS` lists all three client ids (the `aud` of the ID token is the web client id on web and,
with `serverClientId` set in the Flutter app, on Android too).

## 3. Secrets
```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50), end='')" | gcloud secrets create xzapp-secret-key --data-file=-
python3 -c "import secrets; print(secrets.token_urlsafe(24), end='')" | gcloud secrets create xzapp-db-password --data-file=-

for s in xzapp-secret-key xzapp-db-password; do
  gcloud secrets add-iam-policy-binding $s --member serviceAccount:$RUN_SA --role roles/secretmanager.secretAccessor
done

gcloud secrets versions access latest --secret xzapp-db-password; echo   # needed once, for the database role below
```

## 4. Postgres on the VM
SSH in (`gcloud compute ssh <vm> --zone <zone>`), then:

```bash
sudo -u postgres psql -c "CREATE ROLE xzapp LOGIN PASSWORD '<db-password from step 3>';"
sudo -u postgres psql -c "CREATE DATABASE xzapp OWNER xzapp;"
```

- `postgresql.conf` (`sudo -u postgres psql -c 'SHOW config_file;'`): `listen_addresses = 'localhost,<vm-internal-ip>'`
- `pg_hba.conf` (`SHOW hba_file;`), one line for the Cloud Run subnet:
  `host  xzapp  xzapp  <subnet-range>  scram-sha-256`
- `sudo systemctl restart postgresql`

Firewall rule, from your machine (tag the VM if it has no tag yet):

```bash
gcloud compute instances add-tags <vm> --zone <zone> --tags postgres
gcloud compute firewall-rules create allow-cloudrun-postgres --network <network> --direction INGRESS \
  --action ALLOW --rules tcp:5432 --source-ranges <subnet-range> --target-tags postgres
```

## 5. Move the data (before the first deploy)
Restore the local dump on the VM before the first deploy, so the container's `migrate` applies the new migrations on
top of the existing data:

```bash
gcloud compute scp ~/backups/xzapp-<timestamp>.dump <vm>:/tmp/xzapp.dump --zone <zone>
gcloud compute ssh <vm> --zone <zone> -- \
  "PGPASSWORD='<db-password>' pg_restore --no-owner --role xzapp -h localhost -U xzapp -d xzapp /tmp/xzapp.dump && rm /tmp/xzapp.dump"
```

## 6. Build and push the image
Either Cloud Build (no local Docker needed):

```bash
gcloud builds submit --tag $IMAGE .
```

or local Docker:

```bash
gcloud auth configure-docker $REGION-docker.pkg.dev
docker build --platform linux/amd64 -t $IMAGE .
docker push $IMAGE
```

## 7. Environment file
Create `cloudrun.env.yaml` (gitignored; no secrets in it). The service URL is
`https://$SERVICE-<project-number>.$REGION.run.app`:

```yaml
DEBUG: "false"
ALLOWED_HOSTS: "<domain>,xzapp-api-<project-number>.us-central1.run.app"
CSRF_TRUSTED_ORIGINS: "https://<domain>,https://xzapp-api-<project-number>.us-central1.run.app"
DB_HOST: "<vm-internal-ip>"
DB_PORT: "5432"
POSTGRES_DB: "xzapp"
POSTGRES_USER: "xzapp"
GOOGLE_OAUTH_CLIENT_IDS: "<web-client-id>.apps.googleusercontent.com,<android-client-id>.apps.googleusercontent.com,<ios-client-id>.apps.googleusercontent.com"
ALLOWED_EMAILS: "<your-gmail>"
GS_BUCKET_NAME: "<bucket>"
GS_LOCATION: "prod"
```

CORS variables stay unset: behind the load balancer the Flutter web app and the API share one origin.

## 7b. Bucket access for uploaded files
The service reads and writes photos in `<bucket>` with its service account (ADC, no key). Grant it object access on
that bucket only (create, read, delete objects; no ACL or IAM changes on objects); objects stay private, the API
serves them:

```bash
gcloud storage buckets add-iam-policy-binding gs://<bucket> --member=serviceAccount:$RUN_SA --role=roles/storage.objectUser
```

On a service deployed before this step, add `GS_BUCKET_NAME` and `GS_LOCATION` to `cloudrun.env.yaml` and apply it
with the env var update command under "Later deploys".

## 7c. Google Maps store search (Places API)
`GET /api/grocery/places/` calls Places API (New) Autocomplete with the service account (ADC, no API key). The project
needs billing linked and the API enabled:

```bash
gcloud services enable places.googleapis.com
```

Only if searches fail with a serviceusage permission error, let the service account use the project's APIs:

```bash
gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$RUN_SA \
  --role=roles/serviceusage.serviceUsageConsumer
```

Recommended: a budget alert and a daily quota cap on Autocomplete requests (10,000 free calls a month, pricing since
March 2025, far above one user's use). Locally the owner's ADC bills its quota project (`scripts/gcloud-setup.sh`).

## 8. First deploy
```bash
gcloud run deploy $SERVICE --image $IMAGE --region $REGION \
  --service-account $RUN_SA \
  --allow-unauthenticated \
  --min-instances 0 --max-instances 1 \
  --cpu 1 --memory 512Mi \
  --network <network> --subnet <subnet> --vpc-egress private-ranges-only \
  --env-vars-file cloudrun.env.yaml \
  --set-secrets SECRET_KEY=xzapp-secret-key:latest,POSTGRES_PASSWORD=xzapp-db-password:latest
```

- `--allow-unauthenticated`: the app does its own auth (Google login, tokens); every endpoint but
  `/api/auth/google/` refuses requests without a token.
- `private-ranges-only`: only traffic to private IPs (the VM) goes through the VPC; Google's sign-in certificates
  are fetched over the internet directly.
- The container runs `migrate` and then gunicorn on every start (watch the first start:
  `gcloud run services logs read $SERVICE --region $REGION`).

Check it: `curl https://$SERVICE-<project-number>.$REGION.run.app/api/auth/me/` answers 401 with
`{"detail": "Authentication credentials were not provided."}`.

## 9. After the first Google login
Log in once from the Flutter app (this creates your user), then give it the existing data and make a token for the
MCP server. Run the commands locally against the VM database through an SSH tunnel (keeps the token out of Cloud
Logging):

```bash
gcloud compute ssh <vm> --zone <zone> -- -N -L 5433:localhost:5432    # leave running; second terminal:
export DB_HOST=127.0.0.1 DB_PORT=5433 POSTGRES_DB=xzapp POSTGRES_USER=xzapp
export POSTGRES_PASSWORD=$(gcloud secrets versions access latest --secret xzapp-db-password)
export SECRET_KEY=$(gcloud secrets versions access latest --secret xzapp-secret-key)
uv run python manage.py claim_data <your-gmail>
uv run python manage.py create_token <your-gmail> --name mcp     # prints the token once
# Optional, for /api/admin/: uv run python manage.py createsuperuser
```

(`pg_hba.conf` usually already allows `host ... 127.0.0.1/32` for local connections; add a line if the tunnel is
refused.)

Alternative without a tunnel, a Cloud Run job on the same image (its output, so a token, lands in Cloud Logging):

```bash
gcloud run jobs create xzapp-manage --image $IMAGE --region $REGION --service-account $RUN_SA \
  --network <network> --subnet <subnet> --vpc-egress private-ranges-only \
  --env-vars-file cloudrun.env.yaml \
  --set-secrets SECRET_KEY=xzapp-secret-key:latest,POSTGRES_PASSWORD=xzapp-db-password:latest \
  --command python --args manage.py,claim_data,<your-gmail>
gcloud run jobs execute xzapp-manage --region $REGION --wait
```

Then point the MCP server at the deployed API (`README.md`, "MCP server"): `TODO_API_URL=https://<domain>/api/todo`
(or the run.app URL until the load balancer exists) and `XZAPP_API_TOKEN=<token>`.

## 10. Load balancer (later)
Global external Application Load Balancer for `<domain>` with a Google-managed certificate:
- serverless NEG for `xzapp-api` (backend service `xzapp-api-backend`) and one for the Flutter web service;
- URL map: path rule `/api/*` -> `xzapp-api-backend`, default -> the Flutter web backend;
- once it works, optionally close the run.app URL: `gcloud run services update $SERVICE --region $REGION
  --ingress internal-and-cloud-load-balancing`, and drop the run.app host from `ALLOWED_HOSTS` /
  `CSRF_TRUSTED_ORIGINS`.

## Later deploys
Fill the placeholders at the top of the `Makefile` once, then `make deploy` (Cloud Build + `gcloud run deploy` with
the new image; env vars, secrets and network settings stay as set in step 8). Change env vars with
`gcloud run services update $SERVICE --region $REGION --env-vars-file cloudrun.env.yaml --set-secrets
SECRET_KEY=xzapp-secret-key:latest,POSTGRES_PASSWORD=xzapp-db-password:latest` (secrets restated so they stay).
