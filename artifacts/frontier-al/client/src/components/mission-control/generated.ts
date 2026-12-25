/**
 * client/src/components/mission-control/generated.ts
 *
 * AUTO-GENERATED at build time by
 *   artifacts/frontier-al/scripts/generate-mission-control-data.mjs
 *
 * DO NOT EDIT BY HAND — edits will be overwritten on the next prebuild /
 * pretest / precheck run. To change the schema, edit the generator.
 *
 * The data here is the source for the Mission Control dashboard's
 * repository-intelligence panels (Phase 2). All values are derived from
 * local git state, package metadata, session notes, and the .github
 * workflows directory. There is no API, no backend, no polling, no
 * database, no GitHub auth.
 */

/* eslint-disable */
// @ts-nocheck — generated file; the generator enforces the shape and the
// data-contract test (generated.test.ts) catches drift.

export const generated = {
  "schemaVersion": 1,
  "generatedAt": "2026-12-25T02:26:23.270Z",
  "repository": {
    "headSha": "1a46508",
    "headShaFull": "1a465087c4bf2322173272fd22dc109fd44ece38",
    "branch": "feat/ai-governance-pure-module",
    "remoteUrl": "github.com/KudbeeZero/FRONTIERNeXt",
    "commitTimestampIso": "2026-12-24T20:26:14-06:00",
    "commitSubject": "feat(ai): pure candidate governance rules for AI attacks and expansion (not wired)"
  },
  "build": {
    "appVersion": "2.0.1",
    "env": "development",
    "mode": "production",
    "builtAtIso": "2026-12-25T02:26:23.270Z",
    "testTotals": {
      "client": {
        "files": 1,
        "tests": 10,
        "skipped": 0
      },
      "server": {
        "files": 76,
        "tests": 719,
        "skipped": 26
      },
      "captured": true
    },
    "deploy": {
      "mode": "local",
      "url": null
    }
  },
  "workflow": {
    "lastMergedPr": {
      "number": 337,
      "title": "feat(globe): loop AI missile drills and restore missed live launch visuals",
      "mergedSha": "9a92e1c",
      "mergedAt": "2026-12-24T11:32:25Z"
    },
    "lastSessionNote": {
      "date": "2026-12-25",
      "title": "ai governance pure module",
      "filename": "2026-12-25-ai-governance-pure-module.md"
    },
    "lastSessionLog": {
      "prNumber": "337",
      "prTitle": "feat(globe): loop AI missile drills and restore missed live launch visuals",
      "mergeSha": "9a92e1cc111523105fe443932647f8d0942cb22c",
      "date": "2026-12-24T11:32:25Z",
      "filesChanged": "artifacts/frontier-al/client/src/components/game/PlanetGlobe.tsx,artifacts/frontier-al/client/src/components/game/globe/LiveWeaponLayer.tsx,artifacts/frontier-al/client/src/components/game/weapons/WeaponProjectile.tsx,artifacts/frontier-al/client/src/components/game/weapons/WeaponScene.tsx,artifacts/frontier-al/client/src/hooks/useWeapons.ts"
    },
    "latestCompletedLane": "mobile-globe-touch-regression",
    "memoryLayerHeadSha": "1a46508",
    "workflows": [
      {
        "name": "ci",
        "status": "healthy",
        "note": "present at .github/workflows/ci.yml"
      },
      {
        "name": "db-push",
        "status": "healthy",
        "note": "present at .github/workflows/db-push.yml"
      },
      {
        "name": "defender-for-devops",
        "status": "healthy",
        "note": "present at .github/workflows/defender-for-devops.yml"
      },
      {
        "name": "fly-deploy",
        "status": "healthy",
        "note": "present at .github/workflows/fly-deploy.yml"
      },
      {
        "name": "frontier-db-diagnose",
        "status": "healthy",
        "note": "present at .github/workflows/frontier-db-diagnose.yml"
      },
      {
        "name": "memory-session-check",
        "status": "healthy",
        "note": "present at .github/workflows/memory-session-check.yml"
      },
      {
        "name": "session-log",
        "status": "healthy",
        "note": "present at .github/workflows/session-log.yml"
      }
    ]
  },
  "branches": {
    "activeFeatureBranches": [
      "chore/workflow-two-prs-monitor-guard",
      "feat/ai-governance-pure-module",
      "feat/commander-genesis-unit-a",
      "feat/globe-reduced-motion",
      "feat/globe-return-viewpoint",
      "feat/phase-12-battle-command-lab",
      "feat/test-isolation-shared-dev",
      "feat/typescript-7-migration",
      "feat/warfare-truth-notifications",
      "fix/dev-session-recovery",
      "fix/duplicate-asa-plot-mint",
      "fix/shared-asa-chain-check"
    ],
    "staleBranches": [],
    "localOnlyBranches": [
      "clean/phase-12-battle-command-lab",
      "integration/consolidated-20261223",
      "perf/commander-scoped-context",
      "perf/commander-shared-world",
      "perf/persistent-world-cache",
      "preserve/battle-command-lab-4d3a651",
      "preserve/battle-forensics-20261223",
      "preserve/database-lab-1feb5b7",
      "preserve/local-main-34f769a",
      "preserve/phase12-checkout-wip-20261223",
      "preserve/phase12-worktree-full-20261223",
      "preserve/tokenomics-v2-v3-20261223",
      "preserve/wip-109-20261223"
    ]
  }
} as const;

export default generated;
