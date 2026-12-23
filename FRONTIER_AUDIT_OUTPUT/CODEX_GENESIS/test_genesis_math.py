"""Standalone acceptance tests for the Commander DNA v1 math proposal.

Run from this directory with: python -m unittest -v test_genesis_math.py
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from genesis_math import (
    ARCHETYPE_ALIASES,
    ARCHETYPE_BIASES,
    BASE_PROFILES,
    GENESIS_BUDGET,
    TRAIT_MAX,
    TRAIT_MIN,
    TRAIT_ORDER,
    apply_monthly_evolution,
    base_dna,
    canonical_archetype,
    dna_sha256,
    generate_dna,
    modifier_basis_points,
    validate_dna,
    weighted_modifier_basis_points,
)
from simulate import run_simulation


ROOT = Path(__file__).resolve().parent


class CommanderGenesisMathTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.acceptance = json.loads((ROOT / "acceptance_fixtures.json").read_text())
        cls.simulation = json.loads((ROOT / "deterministic_simulation.json").read_text())

    def test_traits_and_archetype_biases_are_balanced(self) -> None:
        self.assertEqual(len(TRAIT_ORDER), 10)
        self.assertEqual(set(BASE_PROFILES), {"sentinel", "phantom", "reaper", "architect", "diplomat"})
        for archetype, bias in ARCHETYPE_BIASES.items():
            self.assertEqual(len(bias), 10, archetype)
            self.assertEqual(sum(bias), 0, archetype)
            dna = base_dna(archetype)
            self.assertEqual(sum(dna), GENESIS_BUDGET, archetype)
            self.assertTrue(all(TRAIT_MIN <= value <= TRAIT_MAX for value in dna), archetype)

    def test_guardian_is_a_sentinel_alias(self) -> None:
        self.assertEqual(ARCHETYPE_ALIASES["guardian"], "sentinel")
        self.assertEqual(canonical_archetype("Guardian"), "sentinel")
        self.assertEqual(base_dna("guardian"), base_dna("sentinel"))

    def test_guardian_acceptance_vector_matches_sentinel_for_same_seed(self) -> None:
        guardian = next(
            (item for item in self.acceptance["vectors"] if item["id"] == "guardian-alias-ascending-bytes"),
            None,
        )
        sentinel = next(
            (item for item in self.acceptance["vectors"] if item["id"] == "sentinel-ascending-bytes"),
            None,
        )
        self.assertIsNotNone(guardian, "Guardian alias acceptance vector is missing")
        self.assertIsNotNone(sentinel, "Sentinel comparison vector is missing")
        self.assertEqual(guardian["archetype"], "Guardian")
        self.assertEqual(guardian["seed_hex"], sentinel["seed_hex"])
        self.assertEqual(guardian["dna"], sentinel["dna"])
        self.assertEqual(guardian["dna_sha256"], sentinel["dna_sha256"])
        self.assertEqual(
            list(generate_dna(bytes.fromhex(guardian["seed_hex"]), guardian["archetype"])),
            guardian["dna"],
        )

    def test_five_corrected_example_profiles_total_500(self) -> None:
        expected = {
            "sentinel": (50, 62, 42, 58, 46, 50, 54, 42, 58, 38),
            "phantom": (60, 45, 55, 40, 60, 45, 45, 40, 65, 45),
            "reaper": (45, 50, 65, 40, 55, 45, 45, 40, 60, 55),
            "architect": (60, 45, 35, 55, 50, 65, 65, 45, 45, 35),
            "diplomat": (58, 60, 40, 60, 50, 42, 45, 65, 40, 40),
        }
        self.assertEqual(BASE_PROFILES, expected)
        for archetype, profile in expected.items():
            self.assertEqual(sum(profile), 500, archetype)

    def test_generation_is_repeatable_bounded_and_total_preserving(self) -> None:
        seed = bytes(range(32))
        for archetype in BASE_PROFILES:
            first = generate_dna(seed, archetype)
            self.assertEqual(first, generate_dna(seed, archetype))
            self.assertEqual(sum(first), GENESIS_BUDGET)
            self.assertTrue(all(TRAIT_MIN <= value <= TRAIT_MAX for value in first))
            self.assertTrue(all(abs(a - b) <= 3 for a, b in zip(first, base_dna(archetype))))

    def test_different_seeds_can_change_all_five_profiles_without_client_reroll_contract(self) -> None:
        seeds = (bytes(32), bytes(range(32)), bytes([255]) * 32)
        for archetype in BASE_PROFILES:
            outputs = {generate_dna(seed, archetype) for seed in seeds}
            self.assertGreater(len(outputs), 1, archetype)

    def test_invalid_seed_archetype_and_dna_are_rejected(self) -> None:
        with self.assertRaises(ValueError):
            generate_dna(b"short", "sentinel")
        with self.assertRaises(ValueError):
            generate_dna(bytes(32), "unknown")
        with self.assertRaises(ValueError):
            validate_dna((50,) * 9)
        with self.assertRaises(ValueError):
            validate_dna((True,) + (50,) * 9)
        with self.assertRaises(ValueError):
            validate_dna((90,) + (50,) * 9)

    def test_diminishing_returns_are_symmetric_monotone_and_capped(self) -> None:
        self.assertEqual(modifier_basis_points(10), -800)
        self.assertEqual(modifier_basis_points(50), 0)
        self.assertEqual(modifier_basis_points(90), 800)
        values = [modifier_basis_points(score) for score in (50, 60, 70, 80, 90)]
        increments = [right - left for left, right in zip(values, values[1:])]
        self.assertTrue(all(delta > 0 for delta in increments))
        self.assertTrue(all(a > b for a, b in zip(increments, increments[1:])))
        for score in range(10, 91):
            self.assertEqual(modifier_basis_points(score), -modifier_basis_points(100 - score))

    def test_weighted_trait_contribution_stays_within_eight_percent(self) -> None:
        dna = validate_dna((90, 10, 90, 10, 90, 10, 90, 10, 90, 10))
        modifier = weighted_modifier_basis_points(
            dna,
            {"INT": 3, "AGG": 2, "LOY": -1, "DIP": -2},
        )
        self.assertGreaterEqual(modifier, -800)
        self.assertLessEqual(modifier, 800)
        self.assertEqual(weighted_modifier_basis_points((50,) * 10, {"INT": 1}), 0)

    def test_evolution_preserves_budget_and_enforces_monthly_trait_caps(self) -> None:
        current = base_dna("architect")
        changed = apply_monthly_evolution(current, {"AGG": -1, "ENG": 1})
        self.assertEqual(sum(changed), GENESIS_BUDGET)
        self.assertEqual(changed[TRAIT_ORDER.index("AGG")], current[TRAIT_ORDER.index("AGG")] - 1)
        with self.assertRaises(ValueError):
            apply_monthly_evolution(current, {"AGG": 1})
        with self.assertRaises(ValueError):
            apply_monthly_evolution(current, {"AGG": -1, "ENG": 1}, {"AGG": 2})
        with self.assertRaises(ValueError):
            apply_monthly_evolution(current, {"AGG": -1, "ENG": 1}, {}, {"AGG": 5})

    def test_acceptance_fixtures_replay_exactly(self) -> None:
        self.assertEqual(self.acceptance["generator_version"], 1)
        self.assertEqual(len(self.acceptance["vectors"]), 16)
        for vector in self.acceptance["vectors"]:
            dna = generate_dna(bytes.fromhex(vector["seed_hex"]), vector["archetype"])
            self.assertEqual(list(dna), vector["dna"], vector["id"])
            self.assertEqual(dna_sha256(dna), vector["dna_sha256"], vector["id"])

    def test_shared_modifier_curve_and_evolution_vectors(self) -> None:
        expected_curve = [-800, -655, -480, -267, 0, 267, 480, 655, 800]
        self.assertEqual(
            [item["basis_points"] for item in self.acceptance["modifier_curve_bp"]],
            expected_curve,
        )
        for vector in self.acceptance["evolution_vectors"]:
            result = apply_monthly_evolution(
                base_dna(vector["archetype"]),
                vector["changes"],
                vector["monthly_points_used"],
                vector["prestige_points_used"],
            )
            self.assertEqual(list(result), vector["dna"], vector["id"])

    def test_deterministic_simulation_matches_checked_in_fixture(self) -> None:
        self.assertEqual(run_simulation(1000), self.simulation)


if __name__ == "__main__":
    unittest.main(verbosity=2)
