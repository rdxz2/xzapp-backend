---
title: Backend Event & External API Logging
status: done
started: 2026-12-12
repos: [xzapp-backend]
links: []
---
# Backend Event & External API Logging

## Goal
Add structured backend event logging and persistent DB logging (`ExternalApiLog`) for every outbound external API call (Vertex AI OCR, Google Places, Google OAuth, Cloud Storage) so raw inputs/outputs, status, and latency are inspectable in Django Admin.

## Decisions
- 2026-12-12: Centralize external API logging + DB persistence in `xzapp/logging.py` with `xzapp.models.ExternalApiLog`. Why: avoid duplicating logging/persistence logic across `accounts`, `finance`, `grocery`, and `xzapp/places.py`; easy inspection of raw Vertex AI OCR responses in admin.

## Findings
- Structured logging + `ExternalApiLog` wired across outbound callers (`95dfbce`, `16c1b08`). Source: `git log` in `xzapp-backend` + conversation `30e18162`. Verified.

## Open questions
- None.

## Next steps
- None (done).

## Log
### 2026-12-12
- Added structured backend event and external API logging (`95dfbce`).
- Added `ExternalApiLog` model + admin + persistence helper (`16c1b08`) to capture raw Vertex AI outputs and external API call metrics.
