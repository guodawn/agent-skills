# UniAgent Studio review checklist

Apply the root and nearest area `AGENTS.md` plus any required repository delivery guidance. Use this checklist to spot gaps and confirm them in the reviewed checkout.

- **Public HTTP routes.** Trace code registration, the surface OpenAPI seam and inventory, the generated route baseline and OpenAPI output, and affected frontend API consumers. Verify the artifacts with their owning commands. Check effective auth middleware for newly reachable handlers.
- **Errors.** Trace outbound errors through domain and HTTP mappings. Check that clients receive the expected business status and that server logs retain the relevant cause without exposing secrets.
- **Configuration.** Check the current naming convention, example values, and owning configuration catalog. Verify the startup behavior when required values are absent.
- **Go edge cases.** Check integer-to-string conversions, structured URL encoding, and newly introduced unwired code. Confirm focused tests exercise any new behavior or failure path.

Use the checkout's actual commands and paths. From `backend/`, the focused Go test command uses `go test -gcflags="all=-N -l" ./<affected>/...` for Mockey compatibility. Route changes can be checked with `bash scripts/dump-routes.sh | diff scripts/routes.baseline -`. Generate OpenAPI into a temporary file with `go run ./cmd/genopenapi <temp-file>` and compare against the checked-in artifact. Expand to build, vet, or broader tests based on impact and repository guidance.
