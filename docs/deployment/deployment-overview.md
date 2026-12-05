# Deployment Overview

Production deployment topology (AWS compute, private S3 bucket configuration, and durable queue selection) is intentionally deferred until Phase 1 prototypes and benchmarks are validated.

CI verification is configured in `.github/workflows/ci.yml` to run install, build, typecheck, lint, and tests on pushes and pull requests to `main`.
