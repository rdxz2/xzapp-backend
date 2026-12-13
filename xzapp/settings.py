import os
import sys
import warnings
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Load environment variables from .env if present (every variable is listed in .env.example)
load_dotenv(BASE_DIR / ".env")


def env_list(name: str) -> list[str]:
    """Comma-separated env var as a list, empty items dropped."""
    return [item.strip() for item in os.environ.get(name, '').split(',') if item.strip()]


DEBUG = os.environ.get('DEBUG', 'false').lower() in ('true', '1', 'yes')

# Database: Postgres when DB_HOST is set, else SQLite (tests and quick local runs)
DB_HOST = os.environ.get('DB_HOST', '')

# Production (Postgres, DEBUG off) must set its own key; debug and SQLite runs fall back to a dev-only key
if DEBUG or not DB_HOST:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'django-insecure-xzapp-dev-only')
else:
    SECRET_KEY = os.environ['SECRET_KEY']

ALLOWED_HOSTS = env_list('ALLOWED_HOSTS')
CSRF_TRUSTED_ORIGINS = env_list('CSRF_TRUSTED_ORIGINS')

# Cloud Run and the load balancer terminate TLS and forward the original scheme in this header
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third party apps
    'rest_framework',
    'knox',
    'corsheaders',
    # Local apps
    'xzapp',
    'accounts',
    'finance',
    'todo',
    'grocery',
    'knowledge',
    'asset',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'todo.events.publish_changes',
]

ROOT_URLCONF = 'xzapp.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'xzapp.wsgi.application'

if DB_HOST:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': os.environ.get('POSTGRES_DB', 'xzapp'),
            'USER': os.environ.get('POSTGRES_USER', 'postgres'),
            'PASSWORD': os.environ.get('POSTGRES_PASSWORD', 'postgres'),
            'HOST': DB_HOST,
            'PORT': os.environ.get('DB_PORT', '5432'),
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': os.environ.get('SQLITE_PATH') or BASE_DIR / 'db.sqlite3',
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# The load balancer only forwards /api/*, so static files (admin) live under it too; served by WhiteNoise
STATIC_URL = '/api/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
# STATIC_ROOT only exists after collectstatic (the image build); runserver and tests serve from the apps directly
warnings.filterwarnings('ignore', message='No directory at: ')

# Uploaded files (xzapp/files.py): a private Cloud Storage bucket when GS_BUCKET_NAME is set (ADC credentials, no
# object ACL: the API serves the bytes), else the local media/ folder. GS_LOCATION prefixes object names (dev, prod).
# Tests keep files in memory, so they never touch the bucket a local .env names.
GS_BUCKET_NAME = os.environ.get('GS_BUCKET_NAME', '')
GS_LOCATION = os.environ.get('GS_LOCATION', '')
if 'test' in sys.argv:
    default_storage = {'BACKEND': 'django.core.files.storage.InMemoryStorage'}
elif GS_BUCKET_NAME:
    default_storage = {
        'BACKEND': 'storages.backends.gcloud.GoogleCloudStorage',
        'OPTIONS': {'bucket_name': GS_BUCKET_NAME, 'location': GS_LOCATION},
    }
else:
    default_storage = {
        'BACKEND': 'django.core.files.storage.FileSystemStorage',
        'OPTIONS': {'location': BASE_DIR / 'media'},
    }
STORAGES = {
    'default': default_storage,
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
}

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['knox.auth.TokenAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'EXCEPTION_HANDLER': 'xzapp.exceptions.exception_handler',
}

# Knox tokens (`Authorization: Token <token>`): never expire, any number per user (one per device + the MCP server)
KNOX_TOKEN_MODEL = 'accounts.Token'
REST_KNOX = {
    'TOKEN_TTL': None,
    'TOKEN_LIMIT_PER_USER': None,
    'AUTH_HEADER_PREFIX': 'Token',
}

# Google sign-in: ID tokens must be issued for one of these OAuth client ids (web, Android, iOS) to an allowed email
GOOGLE_OAUTH_CLIENT_IDS = env_list('GOOGLE_OAUTH_CLIENT_IDS')
ALLOWED_EMAILS = [email.lower() for email in env_list('ALLOWED_EMAILS')]

# CORS: only needed when the Flutter web app is served from another origin (local dev); behind the load balancer
# the app and the API share one origin
CORS_ALLOWED_ORIGINS = env_list('CORS_ALLOWED_ORIGINS')
CORS_ALLOWED_ORIGIN_REGEXES = env_list('CORS_ALLOWED_ORIGIN_REGEXES')
CORS_EXPOSE_HEADERS = ['Content-Disposition']  # CSV export filename

# Vertex AI (grocery receipt OCR, called with ADC; empty project = ADC's quota/service-account project)
VERTEX_AI_PROJECT = os.environ.get('VERTEX_AI_PROJECT', '')
VERTEX_AI_LOCATION = os.environ.get('VERTEX_AI_LOCATION', 'global')
VERTEX_AI_MODEL = os.environ.get('VERTEX_AI_MODEL', 'gemini-3.8-flash')

# Logging: stream app INFO+ logs to console (captured by docker compose and Cloud Run; PYTHONUNBUFFERED=1 in Dockerfile)
_APP_LOGGER = {'handlers': ['console'], 'level': 'INFO', 'propagate': False}
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'app': {
            'format': '[%(asctime)s] %(levelname)s %(name)s: %(message)s',
            'datefmt': '%Y-%m-%d %H:%M:%S',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'app',
        },
    },
    'loggers': {
        'xzapp': _APP_LOGGER,
        'accounts': _APP_LOGGER,
        'finance': _APP_LOGGER,
        'grocery': _APP_LOGGER,
        'knowledge': _APP_LOGGER,
        'todo': _APP_LOGGER,
    },
}
