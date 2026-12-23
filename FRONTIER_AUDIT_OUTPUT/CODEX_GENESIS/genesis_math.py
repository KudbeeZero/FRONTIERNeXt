"""Pure Commander Genesis v1 math. No application or network dependencies."""

from __future__ import annotations

import hashlib
from collections.abc import Mapping, Sequence


GENERATOR_VERSION = 1
GENESIS_BUDGET = 500
TRAIT_MIN = 10
TRAIT_MAX = 90
TRAIT_ORDER = ("INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES")
ARCHETYPES = ("sentinel", "phantom", "reaper", "architect", "diplomat")
ARCHETYPE_ALIASES = {"guardian": "sentinel"}

# Each profile is 50 in every trait plus a zero-sum archetype bias.
ARCHETYPE_BIASES: dict[str, tuple[int, ...]] = {
    "sentinel":  (0, 12, -8, 8, -4, 0, 4, -8, 8, -12),
    "phantom":   (10, -5, 5, -10, 10, -5, -5, -10, 15, -5),
    "reaper":    (-5, 0, 15, -10, 5, -5, -5, -10, 10, 5),
    "architect": (10, -5, -15, 5, 0, 15, 15, -5, -5, -15),
    "diplomat":  (8, 10, -10, 10, 0, -8, -5, 15, -10, -10),
}

BASE_PROFILES: dict[str, tuple[int, ...]] = {
    name: tuple(50 + bias for bias in ARCHETYPE_BIASES[name]) for name in ARCHETYPES
}

# Disjoint pairs keep each generated score within three points of its archetype template.
_JITTER_PAIRS = ((0, 9), (1, 2), (3, 7), (4, 8), (5, 6))
_SEED_DOMAIN = b"FRONTIER-COMMANDER-DNA/1\x00"
_MAX_TRAIT_MODIFIER_BP = 800
_CURVE_K = 80
_CURVE_EDGE_DISTANCE = 40


def canonical_archetype(archetype: str) -> str:
    if not isinstance(archetype, str):
        raise ValueError("archetype must be a string")
    name = archetype.strip().lower()
    name = ARCHETYPE_ALIASES.get(name, name)
    if name not in ARCHETYPE_BIASES:
        raise ValueError("unknown Commander archetype")
    return name


def _validate_trait_value(value: object) -> int:
    if type(value) is not int or not TRAIT_MIN <= value <= TRAIT_MAX:
        raise ValueError("trait values must be integers from 10 through 90")
    return value


def validate_dna(dna: Sequence[object]) -> tuple[int, ...]:
    if isinstance(dna, (str, bytes, bytearray)):
        raise ValueError("DNA must be a sequence of ten trait values")
    values = tuple(_validate_trait_value(value) for value in dna)
    if len(values) != len(TRAIT_ORDER):
        raise ValueError("DNA must contain exactly ten trait values")
    if sum(values) != GENESIS_BUDGET:
        raise ValueError("DNA must total exactly 500 points")
    return values


def base_dna(archetype: str) -> tuple[int, ...]:
    return BASE_PROFILES[canonical_archetype(archetype)]


def generate_dna(server_seed: bytes, archetype: str) -> tuple[int, ...]:
    """Generate a reproducible profile from a server-owned 32-byte seed.

    The caller must create and persist the seed server-side. It is not a client
    parameter or response field. A versioned domain separator prevents this
    algorithm from being silently reused for a different generation version.
    """
    if type(server_seed) is not bytes or len(server_seed) != 32:
        raise ValueError("server seed must be exactly 32 bytes")
    name = canonical_archetype(archetype)
    scores = list(base_dna(name))
    domain = _SEED_DOMAIN + server_seed + name.encode("ascii")

    for pair_index, (left, right) in enumerate(_JITTER_PAIRS):
        block = hashlib.sha256(domain + pair_index.to_bytes(1, "big")).digest()
        amount = block[0] % 4  # 0..3 points, transferred rather than created.
        donor, receiver = (left, right) if block[1] & 1 == 0 else (right, left)
        if amount:
            scores[donor] -= amount
            scores[receiver] += amount

    return validate_dna(scores)


def dna_sha256(dna: Sequence[object]) -> str:
    """Hash the canonical ten-byte integer vector, not a JSON serialization."""
    return hashlib.sha256(bytes(validate_dna(dna))).hexdigest()


def modifier_basis_points(score: int) -> int:
    """Return the bounded, concave trait contribution in basis points.

    m(d) = sign(score - 50) * round_half_up(2400 * d / (d + 80))
    where d = abs(score - 50). The allowed domain makes the result at most 800 bp.
    """
    value = _validate_trait_value(score)
    distance = abs(value - 50)
    if distance == 0:
        return 0
    denominator = distance + _CURVE_K
    magnitude = (2400 * distance + denominator // 2) // denominator
    return magnitude if value > 50 else -magnitude


def weighted_modifier_basis_points(
    dna: Sequence[object], weights: Mapping[str, int]
) -> int:
    """Combine declared trait contributions as one normalized, bounded delta.

    Weights may be positive or negative integer coefficients. Normalization by
    absolute weight sum prevents adding several DNA traits from multiplying the
    per-trait cap. The returned DNA-only adjustment is clamped to +/-800 bp.
    """
    values = validate_dna(dna)
    if not isinstance(weights, Mapping) or not weights:
        raise ValueError("weights must be a non-empty trait-to-integer mapping")
    index_by_trait = {trait: index for index, trait in enumerate(TRAIT_ORDER)}
    numerator = 0
    denominator = 0
    for trait, weight in weights.items():
        if trait not in index_by_trait or type(weight) is not int:
            raise ValueError("weights must use known trait IDs and integer coefficients")
        numerator += modifier_basis_points(values[index_by_trait[trait]]) * weight
        denominator += abs(weight)
    if denominator == 0:
        raise ValueError("at least one trait weight must be non-zero")
    magnitude = (abs(numerator) + denominator // 2) // denominator
    result = magnitude if numerator >= 0 else -magnitude
    return max(-_MAX_TRAIT_MODIFIER_BP, min(_MAX_TRAIT_MODIFIER_BP, result))


def apply_monthly_evolution(
    current_dna: Sequence[object],
    changes: Mapping[str, int],
    monthly_points_used: Mapping[str, int] | None = None,
    prestige_points_used: Mapping[str, int] | None = None,
) -> tuple[int, ...]:
    """Apply zero-sum reallocation under monthly and per-prestige trait caps.

    ``monthly_points_used`` counts absolute points already moved for each trait
    in the current month; ``prestige_points_used`` counts them for the current
    prestige window. The caps are two and five respectively.
    """
    current = validate_dna(current_dna)
    if not isinstance(changes, Mapping) or not changes:
        raise ValueError("changes must be a non-empty trait-to-integer mapping")
    used = monthly_points_used or {}
    prestige_used = prestige_points_used or {}
    if not isinstance(used, Mapping) or not isinstance(prestige_used, Mapping):
        raise ValueError("monthly usage must be a trait-to-integer mapping")
    index_by_trait = {trait: index for index, trait in enumerate(TRAIT_ORDER)}
    for usage, cap in ((used, 2), (prestige_used, 5)):
        for trait, points in usage.items():
            if trait not in index_by_trait or type(points) is not int or not 0 <= points <= cap:
                raise ValueError("evolution usage exceeds its trait limit")
    delta = [0] * len(TRAIT_ORDER)
    for trait, amount in changes.items():
        if trait not in index_by_trait or type(amount) is not int:
            raise ValueError("changes must use known trait IDs and integer values")
        delta[index_by_trait[trait]] = amount
    if sum(delta) != 0:
        raise ValueError("evolution must reallocate points without changing the budget")

    updated = list(current)
    for trait, index in index_by_trait.items():
        used_points = used.get(trait, 0)
        prestige_points = prestige_used.get(trait, 0)
        if used_points + abs(delta[index]) > 2:
            raise ValueError("monthly evolution exceeds two moved points for a trait")
        if prestige_points + abs(delta[index]) > 5:
            raise ValueError("prestige evolution exceeds five moved points for a trait")
        updated[index] += delta[index]
    return validate_dna(updated)
