/** Fixed panel text. It is never taken from a payload, so a payload cannot change what it says. */
import { CONTINUUM_LAB_SCHEMA } from "@shared/continuumLab";

export const LAB_BANNER = "SIMULATION — NO REAL RESOURCES";
export const LAB_FOOTNOTE = "Results are simulated; your actual inventory and world remain unchanged.";
export const LAB_OFF_TEXT = "Continuum Lab is not enabled on this server.";
export const LAB_DENSITY_TEXT =
  `Wake rate, replay depth, density and drift are not part of ${CONTINUUM_LAB_SCHEMA}. They appear here once a later schema version carries approved benchmark results.`;
export const LAB_TIMING_NOTE = "Timings are from a single territory. They say nothing about scale.";
export const LAB_TIMING_NOTE_EXPERIMENT = "The total includes the engine process start-up. One local run.";
export const LAB_TIMING_NOTE_FIXTURE = "These timings are invented for a test fixture. They are not measurements.";
export const LAB_UNSUPPORTED_TEXT = "UNSUPPORTED";
export const LAB_GUIDE =
  "Two separate questions. Correctness: do both engines give exactly the same answer? Performance: how long did each take? A fast answer that differs is wrong; an exact match says nothing about speed.";
export const LAB_AXIS_CORRECTNESS = "MATHEMATICAL CORRECTNESS — exact comparison, no tolerance";
export const LAB_AXIS_PERFORMANCE = "PERFORMANCE — time taken, one local run (not correctness)";
export const LAB_NOT_MEASURED = "not measured";
/** Evidence kinds a later schema may carry. Names only: no field, value or unit is assumed here. */
export const LAB_PENDING_EVIDENCE = ["Wake rate", "Replay depth", "Density", "Drift"] as const;
export const LAB_PENDING_STATUS = `not measured — not part of ${CONTINUUM_LAB_SCHEMA}`;
export const LAB_NO_RUN_TEXT = "No recorded run for this fixture and horizon.";
