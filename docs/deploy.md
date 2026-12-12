# Deploy runbook (Cloud Run + Postgres Docker on GCE VM)

Step-by-step reference for the production deployment of `xzapp-backend`.

## Production configuration

| Setting | Value |
| :--- | :--- |
| **GCP Project** | `xz12321` (project number `628308393194`) |
| **Region** | `us-central1` |
| **gcloud config** | `.config/gcloud` in this repo (never `~/.config/gcloud`; initialized via `scripts/gcloud-setup.sh xz12321`) |
| **Artifact Registry** | `us-central1-docker.pkg.dev/xz12321/xzapp/backend` |
| **Cloud Run Service** | `xzapp-backend` (`https://xzapp-backend-628308393194.us-central1.run.app`) |
| **Frontend Origin (CORS)** | `https://xzapp-flutter-web-628308393194.us-central1.run.app` |
| **Runtime Service Account** | `xzapp-12321@xz12321.iam.gserviceaccount.com` |
| **Cloud Storage Bucket** | `gs://xzapp12321` (`GS_LOCATION=prod`) |
| **VPC / Subnet** | `default` / `default` (`10.128.0.0/20`, Direct VPC egress `private-ranges-only`) |
| **Postgres VM** | `instance-20261205-081916` (`us-central1-f`, internal IP `10.128.0.2`, no external IP, tag `allow-in-postgres-xzapp`) |
| **Firewall Rule** | `allow-cloudrun-postgres` (`INGRESS`, `tcp:5432`, `10.128.0.0/20` → `allow-in-postgres-xzapp`) |
| **Secret Manager** | `xzapp-secret-key` (`SECRET_KEY`), `xzapp-db-password` (`POSTGRES_PASSWORD`) |

---

## Routine deploys

From the repo root (`Makefile` exports `CLOUDSDK_CONFIG=$PWD/.config/gcloud`):

```bash
make deploy
```

This builds `us-central1-docker.pkg.dev/xz12321/xzapp/backend:<git-sha>` with Cloud Build and deploys it to `xzapp-backend` (keeping existing env vars, secrets, and Direct VPC egress settings; the container runs `python manage.py migrate --noinput` on startup).

To update environment variables after editing the gitignored `cloudrun.env.yaml`:

```bash
export CLOUDSDK_CONFIG="$PWD/.config/gcloud"
gcloud run services update xzapp-backend \
  --project=xz12321 \
  --region=us-central1 \
  --env-vars-file=cloudrun.env.yaml \
  --set-secrets="SECRET_KEY=xzapp-secret-key:latest,POSTGRES_PASSWORD=xzapp-db-password:latest"
```

---

## Initial one-time setup (reference)

Every command below uses this repo's personal gcloud config:

```bash
export CLOUDSDK_CONFIG="$PWD/.config/gcloud"
export PROJECT_ID=xz12321
export PROJECT_NUMBER=628308393194
export REGION=us-central1
export REPOSITORY=xzapp
export SERVICE=xzapp-backend
export RUN_SA="xzapp-12321@${PROJECT_ID}.iam.gserviceaccount.com"
export IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPOSITORY}/backend:$(git rev-parse --short HEAD)"
```

### 1. APIs, Artifact Registry, and IAM

```bash
gcloud services enable \
  run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com compute.googleapis.com places.googleapis.com \
  aiplatform.googleapis.com \
  --project="${PROJECT_ID}"

gcloud artifacts repositories create "${REPOSITORY}" \
  --project="${PROJECT_ID}" --repository-format=docker --location="${REGION}"

# Runtime SA roles (Artifact Registry, Secret Manager, GCS photos, Places API, Vertex AI OCR)
for role in roles/artifactregistry.reader roles/secretmanager.secretAccessor \
            roles/storage.objectUser roles/serviceusage.serviceUsageConsumer \
            roles/aiplatform.user; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${RUN_SA}" --role="${role}"
done

# Cloud Build default SA roles
for role in roles/artifactregistry.writer roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role="${role}"
done
gcloud storage buckets add-iam-policy-binding "gs://${PROJECT_ID}_cloudbuild" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/storage.objectViewer"
```

### 2. Secrets (Secret Manager)

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50), end='')" \
  | gcloud secrets create xzapp-secret-key --project="${PROJECT_ID}" --replication-policy=automatic --data-file=-

python3 -c "import secrets; print(secrets.token_urlsafe(24), end='')" \
  | gcloud secrets create xzapp-db-password --project="${PROJECT_ID}" --replication-policy=automatic --data-file=-
```

### 3. Firewall rule & Postgres Docker container on the VM

Firewall rule allowing Cloud Run's Direct VPC egress subnet (`10.128.0.0/20`) to reach Postgres on the VM:

```bash
gcloud compute firewall-rules create allow-cloudrun-postgres \
  --project="${PROJECT_ID}" \
  --network=default \
  --direction=INGRESS \
  --action=ALLOW \
  --rules=tcp:5432 \
  --source-ranges=10.128.0.0/20 \
  --target-tags=allow-in-postgres-xzapp
```

On `instance-20261205-081916` (`us-central1-f`, internal IP `10.128.0.2`), the `postgres` (`postgres:18`) container mounts named volume `pgdata:/var/lib/postgresql` and binds both loopback and the internal VPC IP (the VM has no external IP):

```bash
sudo docker run -d \
  --name postgres \
  --restart unless-stopped \
  -p 127.0.0.1:5432:5432 \
  -p 10.128.0.2:5432:5432 \
  -v pgdata:/var/lib/postgresql \
  postgres:18
```

Create the `xzapp` role and database using the password stored in Secret Manager:

```bash
DB_PASS="$(gcloud secrets versions access latest --secret=xzapp-db-password --project="${PROJECT_ID}")"
gcloud compute ssh instance-20261205-081916 --zone=us-central1-f --project="${PROJECT_ID}" -- \
  "sudo docker exec -i postgres psql -U postgres -v ON_ERROR_STOP=1 -c \"CREATE ROLE xzapp LOGIN PASSWORD '${DB_PASS}';\" -c \"CREATE DATABASE xzapp OWNER xzapp;\""
```

### 4. Environment file (`cloudrun.env.yaml`, gitignored)

No secrets live in this file (`SECRET_KEY` and `POSTGRES_PASSWORD` come from Secret Manager):

```yaml
DEBUG: "false"
ALLOWED_HOSTS: "xzapp-backend-628308393194.us-central1.run.app"
CSRF_TRUSTED_ORIGINS: "https://xzapp-backend-628308393194.us-central1.run.app"
CORS_ALLOWED_ORIGINS: "https://xzapp-flutter-web-628308393194.us-central1.run.app"
DB_HOST: "10.128.0.2"
DB_PORT: "5432"
POSTGRES_DB: "xzapp"
POSTGRES_USER: "xzapp"
GOOGLE_OAUTH_CLIENT_IDS: "<web-client-id>,<android-client-id>,<ios-client-id>"
ALLOWED_EMAILS: "<your-gmail>"
GS_BUCKET_NAME: "xzapp12321"
GS_LOCATION: "prod"
```

### 5. First build & Cloud Run deploy

```bash
gcloud builds submit --project="${PROJECT_ID}" --region="${REGION}" --tag="${IMAGE}" .

gcloud run deploy "${SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${IMAGE}" \
  --service-account="${RUN_SA}" \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --cpu=1 \
  --memory=512Mi \
  --port=8080 \
  --network=default \
  --subnet=default \
  --vpc-egress=private-ranges-only \
  --env-vars-file=cloudrun.env.yaml \
  --set-secrets="SECRET_KEY=xzapp-secret-key:latest,POSTGRES_PASSWORD=xzapp-db-password:latest"
```

- `--allow-unauthenticated`: Cloud Run is reachable over HTTPS while Django enforces Google Sign-In (`ALLOWED_EMAILS`) and Knox tokens on every endpoint except `/api/auth/google/`.
- `private-ranges-only`: only traffic to private IPs (`10.128.0.2`) routes through the VPC; outbound calls to Google APIs go directly over the internet.

Verify:

```bash
curl -si -H "Origin: https://xzapp-flutter-web-628308393194.us-central1.run.app" \
  https://xzapp-backend-628308393194.us-central1.run.app/api/auth/me/
```

Expected: `HTTP/2 401` with `{"detail":"Authentication credentials were not provided."}` and `access-control-allow-origin: https://xzapp-flutter-web-628308393194.us-central1.run.app`.

---

## Running `manage.py` against prod (SSH tunnel)

After your first Google login in the app, you can run management commands (e.g. creating an MCP token or superuser) locally through an IAP SSH tunnel so tokens never appear in Cloud Logging:

```bash
export CLOUDSDK_CONFIG="$PWD/.config/gcloud"
gcloud compute ssh instance-20261205-081916 --zone=us-central1-f --project=xz12321 -- -N -L 5433:127.0.0.1:5432
```

In a second terminal:

```bash
export CLOUDSDK_CONFIG="$PWD/.config/gcloud"
export DB_HOST=127.0.0.1 DB_PORT=5433 POSTGRES_DB=xzapp POSTGRES_USER=xzapp
export POSTGRES_PASSWORD="$(gcloud secrets versions access latest --secret=xzapp-db-password --project=xz12321)"
export SECRET_KEY="$(gcloud secrets versions access latest --secret=xzapp-secret-key --project=xz12321)"
uv run python manage.py create_token <your-gmail> --name mcp
# Optional, for /api/admin/: uv run python manage.py createsuperuser
```

## Optional: Load balancer & custom domain (later)

If you later front both `xzapp-backend` and `xzapp-flutter-web` with a single HTTPS Load Balancer:
- Route `/api/*` → serverless NEG for `xzapp-backend`, default → serverless NEG for `xzapp-flutter-web`.
- Add the custom domain to `ALLOWED_HOSTS` / `CSRF_TRUSTED_ORIGINS`, clear `CORS_ALLOWED_ORIGINS`, and rebuild the web app with `BACKEND_URL=""`.
