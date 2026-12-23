"""Reproducible local simulation and acceptance-vector writer for DNA v1."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from genesis_math import (
    ARCHETYPES,
    ARCHETYPE_BIASES,
    BASE_PROFILES,
    GENERATOR_VERSION,
    GENESIS_BUDGET,
    TRAIT_MAX,
    TRAIT_MIN,
    TRAIT_ORDER,
    apply_monthly_evolution,
    base_dna,
    dna_sha256,
    generate_dna,
    modifier_basis_points,
)


ROOT = Path(__file__).resolve().parent
_SIMULATION_DOMAIN = b"FRONTIER-CODEX-GENESIS-SIMULATION/1\x00"


def build_acceptance_fixtures() -> dict:
    seed_cases = (
        ("zero-seed", bytes(32)),
        ("ascending-bytes", bytes(range(32))),
        ("all-ff", bytes([255]) * 32),
    )
    vectors = []
    for archetype in ARCHETYPES:
        for label, seed in seed_cases:
            dna = generate_dna(seed, archetype)
            vectors.append({
                "id": f"{archetype}-{label}",
                "archetype": archetype,
                "seed_hex": seed.hex(),
                "dna": list(dna),
                "dna_sha256": dna_sha256(dna),
            })
    evolution_specs = (
        {
            "id": "architect-month-one-aggression-to-engineering",
            "archetype": "architect",
            "changes": {"AGG": -1, "ENG": 1},
            "monthly_points_used": {},
            "prestige_points_used": {},
        },
        {
            "id": "phantom-monthly-and-prestige-boundary",
            "archetype": "phantom",
            "changes": {"AGG": -2, "LDR": 2},
            "monthly_points_used": {},
            "prestige_points_used": {"AGG": 3, "LDR": 3},
        },
    )
    evolution_vectors = []
    for case in evolution_specs:
        result = apply_monthly_evolution(
            base_dna(case["archetype"]), case["changes"],
            case["monthly_points_used"], case["prestige_points_used"],
        )
        evolution_vectors.append({**case, "dna": list(result)})

    return {
        "generator_version": GENERATOR_VERSION,
        "trait_order": list(TRAIT_ORDER),
        "seed_cases_per_archetype": len(seed_cases),
        "vectors": vectors,
        "modifier_curve_bp": [
            {"score": score, "basis_points": modifier_basis_points(score)}
            for score in range(10, 91, 10)
        ],
        "evolution_vectors": evolution_vectors,
    }


def run_simulation(samples_per_archetype: int = 1000) -> dict:
    if type(samples_per_archetype) is not int or samples_per_archetype < 1:
        raise ValueError("samples_per_archetype must be a positive integer")

    results = {}
    all_valid = True
    max_jitter = 0
    corpus_digest = hashlib.sha256()

    for archetype in ARCHETYPES:
        minima = [TRAIT_MAX] * len(TRAIT_ORDER)
        maxima = [TRAIT_MIN] * len(TRAIT_ORDER)
        totals = [0] * len(TRAIT_ORDER)
        digest = hashlib.sha256()
        template = BASE_PROFILES[archetype]
        for index in range(samples_per_archetype):
            seed_material = _SIMULATION_DOMAIN + archetype.encode("ascii") + index.to_bytes(4, "big")
            seed = hashlib.sha256(seed_material).digest()
            dna = generate_dna(seed, archetype)
            all_valid = all_valid and sum(dna) == GENESIS_BUDGET
            all_valid = all_valid and all(TRAIT_MIN <= value <= TRAIT_MAX for value in dna)
            max_jitter = max(max_jitter, *(abs(value - base) for value, base in zip(dna, template)))
            digest.update(bytes(dna))
            corpus_digest.update(bytes(dna))
            for position, value in enumerate(dna):
                minima[position] = min(minima[position], value)
                maxima[position] = max(maxima[position], value)
                totals[position] += value

        results[archetype] = {
            "samples": samples_per_archetype,
            "trait_min": dict(zip(TRAIT_ORDER, minima)),
            "trait_max": dict(zip(TRAIT_ORDER, maxima)),
            "mean_hundredths": {
                trait: (total * 100 + samples_per_archetype // 2) // samples_per_archetype
                for trait, total in zip(TRAIT_ORDER, totals)
            },
            "dna_corpus_sha256": digest.hexdigest(),
            "bias_sum": sum(ARCHETYPE_BIASES[archetype]),
        }

    return {
        "generator_version": GENERATOR_VERSION,
        "simulation_domain": _SIMULATION_DOMAIN.decode("ascii").rstrip("\x00"),
        "samples_per_archetype": samples_per_archetype,
        "archetypes": len(ARCHETYPES),
        "total_profiles": samples_per_archetype * len(ARCHETYPES),
        "all_profiles_total_500_and_bounded": all_valid,
        "all_biases_net_zero": all(sum(ARCHETYPE_BIASES[name]) == 0 for name in ARCHETYPES),
        "max_abs_jitter_from_template": max_jitter,
        "corpus_sha256": corpus_digest.hexdigest(),
        "per_archetype": results,
    }


def write_fixtures(root: Path = ROOT) -> tuple[Path, Path]:
    acceptance_path = root / "acceptance_fixtures.json"
    simulation_path = root / "deterministic_simulation.json"
    acceptance_path.write_text(
        json.dumps(build_acceptance_fixtures(), indent=2, sort_keys=False) + "\n",
        encoding="utf-8",
    )
    simulation_path.write_text(
        json.dumps(run_simulation(1000), indent=2, sort_keys=False) + "\n",
        encoding="utf-8",
    )
    return acceptance_path, simulation_path


if __name__ == "__main__":
    for path in write_fixtures():
        print(path.name)
