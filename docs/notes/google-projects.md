# Google projects (job 1), recorded 7 Dec 2026

Not secret. From the owner's Project settings screenshots.

| Role | Project name | Project ID | Project number |
|---|---|---|---|
| Practice (latihan) | INDO HPL POS LATIHAN | `indo-hpl-pos-latihan` | 438077257381 |
| Production (produksi) | Kasir Toko IH | `kasir-toko-ih` | 41718680462 |

Both projects sit under a Google Cloud **organization** (Parent org/folder in GCP), not "No organization".
Organization policies may therefore apply (for example domain-restricted sharing, no service-account keys,
restrictions on Cloud SQL public IP or on Workload Identity providers). To be checked before job 2 Part B.

## Organization check (B2a), result of 7 Dec 2026

Both projects: parent organization 280013845632, no rules set on the projects themselves, same effective rules on both.

| Rule | Effective | Consequence |
|---|---|---|
| iam.allowedPolicyMemberDomains | allow all | gmail second owner and allUsers invoker not blocked by this rule |
| iam.workloadIdentityPoolProviders | allow all | GitHub WIF possible |
| gcp.resourceLocations | allow all | Jakarta allowed |
| sql.restrictPublicIp | off | Data Connect's public-IP instance allowed |
| serviceuser/restrictServiceUsage, cloudbuild, cloudfunctions, run ingress | allow all | no blocks |
| iam.disableServiceAccountKeyCreation | ON | no key files; Part E stays blocked (WIF only) |
| iam.automaticIamGrantsForDefaultServiceAccounts | ON | pipeline must grant the compute default SA what the functions build needs |
| iam.managed.* and run.managed.requireInvokerIam | not readable (orgpolicy API off) | follow-up check (H) enables orgpolicy.googleapis.com in practice and reads them |

Organization: no Workspace/Cloud Identity customer. The owner holds resourcemanager.organizationAdmin (may grant roles: yes; may set org policies: no).
Rules set on the organization (v1 list): compute.restrictProtocolForwardingCreationForTypes, compute.setNewProjectDefaultToZonalDNSOnly, iam.automaticIamGrantsForDefaultServiceAccounts, iam.disableServiceAccountKeyCreation, iam.disableServiceAccountKeyUpload, storage.uniformBucketLevelAccess.

### Follow-up check (H), 7 Dec 2026

orgpolicy.googleapis.com switched on in the practice project (read-only use). Effective on both projects: iam.managed.allowedPolicyMembers, iam.managed.disableServiceAccountKeyCreation and run.managed.requireInvokerIam all `enforce: false`. Rules set on the organization (v2 list, all kinds) are the same six as the v1 list. Outcome: no rule to reset; Part B/C go ahead unchanged; a @gmail.com second owner is not blocked; public invoker for the count-link function is not blocked. Still to handle in the pipeline: iam.automaticIamGrantsForDefaultServiceAccounts (grant the compute default service account what the functions build needs).

## Job 2 finished, 7 Dec 2026

Part A (web app `kasir`, Email/Password) done in both projects. Part B (practice) B3–B12 done. Part C (production) C2–C10 done; C10 showed: For production, kasir-toko-ih, 41718680462, Deploy account found, Provider ACTIVE, Rule containing repository_owner_id '6465917', repository_id '1484585802', event_name 'workflow_dispatch' and ending in run_attempt == '1'. Part E not done (blocked by iam.disableServiceAccountKeyCreation, and not needed).

## Health check run #1 (Mon 7 Dec 2026)

GitHub Actions run 47750182210, workflow Cek kesehatan, input keduanya, commit c3512eb, run attempt 1, started by the owner (id 6465917) with Run workflow.

| Project | PASS | FAIL | CANNOT-READ | NOTE |
|---|---|---|---|---|
| latihan (indo-hpl-pos-latihan, 438077257381) | 12 | 0 | 0 | 6 |
| produksi (kasir-toko-ih, 41718680462) | 12 | 0 | 0 | 6 |

- Sign-in through pool github-actions / provider pos-indo-hpl works on both; production's C3 rule accepted the owner's first attempt.
- Deploy account holds exactly the 12 B8/C6 roles, every sample permission, all 29 permissions firebase deploy checks for, and none of the 6 must-not permissions.
- Billing on, 21 services on, Firebase ACTIVE, web app kasir registered and its config readable, Email/Password on, email link off.
- NOTE rows (expected): pos-fungsi not created; build account lacks cloudbuild.builds.builder; no SQL Connect service, no Cloud SQL instance yet (stage 5).
- Pipeline gaps to grant before the first functions deploy: secretmanager.versions.get, secretmanager.secrets.get, secretmanager.secrets.getIamPolicy (roles/secretmanager.viewer on github-deploy).

