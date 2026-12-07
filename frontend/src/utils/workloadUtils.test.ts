import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateUtilizationPercentage,
  formatUtilization,
  isCapacityExceeded,
  getUtilizationBarWidth,
  getUtilizationBarColor,
  resolveTechnicianWorkloadLimit,
  calculateTeamAverageUtilization,
  calculateTeamAggregateUtilization,
  DEFAULT_WORKLOAD_LIMIT,
} from "./workloadUtils.ts";

test("Scenario 1: Zero incidents", () => {
  const active = 0;
  const limit = 10000;
  const util = calculateUtilizationPercentage(active, limit);

  assert.equal(util, 0);
  assert.equal(formatUtilization(util), "0%");
  assert.equal(isCapacityExceeded(util), false);
  assert.equal(getUtilizationBarWidth(util), 0);
});

test("Scenario 2: Normal utilization (416 active / 10,000 limit)", () => {
  const active = 416;
  const limit = 10000;
  const util = calculateUtilizationPercentage(active, limit);

  assert.equal(util, 4.16);
  assert.equal(formatUtilization(util), "4.16%");
  assert.equal(isCapacityExceeded(util), false);
  assert.equal(getUtilizationBarWidth(util), 4.16);
  assert.equal(getUtilizationBarColor(util), "var(--accent, #1F6FEB)");
});

test("Scenario 3: Full capacity (10,000 active / 10,000 limit)", () => {
  const active = 10000;
  const limit = 10000;
  const util = calculateUtilizationPercentage(active, limit);

  assert.equal(util, 100);
  assert.equal(formatUtilization(util), "100%");
  assert.equal(isCapacityExceeded(util), false);
  assert.equal(getUtilizationBarWidth(util), 100);
  assert.equal(getUtilizationBarColor(util), "var(--critical, #EF4444)");
});

test("Scenario 4: Capacity exceeded (12,000 active / 10,000 limit -> 120%)", () => {
  const active = 12000;
  const limit = 10000;
  const util = calculateUtilizationPercentage(active, limit);

  assert.equal(util, 120);
  assert.equal(formatUtilization(util), "120%");
  assert.equal(isCapacityExceeded(util), true);
  // Bar width should be clamped to 100% so it doesn't overflow the UI track
  assert.equal(getUtilizationBarWidth(util), 100);
  assert.equal(getUtilizationBarColor(util), "var(--critical, #EF4444)");
});

test("Scenario 5: Dynamic limit resolution", () => {
  const mockGroups = [
    { id: "grp-1", name: "support 1", max_active_tickets: 10000 },
    { id: "grp-2", name: "Network Team", max_active_tickets: 75 },
    { id: "grp-3", name: "Default Team", max_active_tickets: 50 },
  ] as any;

  // Resolves by direct assignment_group_id
  const limit1 = resolveTechnicianWorkloadLimit(
    { id: "user-1", assignment_group_id: "grp-1" },
    mockGroups
  );
  assert.equal(limit1, 10000);

  // Resolves by group_name
  const limit2 = resolveTechnicianWorkloadLimit(
    { id: "user-2", group_name: "Network Team" },
    mockGroups
  );
  assert.equal(limit2, 75);

  // Falls back to DEFAULT_WORKLOAD_LIMIT when unassigned
  const limitDefault = resolveTechnicianWorkloadLimit(
    { id: "user-3" },
    mockGroups
  );
  assert.equal(limitDefault, DEFAULT_WORKLOAD_LIMIT);
});

test("Scenario 6: Team average and aggregate utilization", () => {
  const agentUtils = [4.16, 50.0, 100.0];
  const avg = calculateTeamAverageUtilization(agentUtils);
  assert.equal(avg, 51.39);

  // Aggregate capacity utilization across whole team
  const totalActive = 416 + 25 + 50; // 491
  const totalCapacity = 10000 + 50 + 50; // 10100
  const agg = calculateTeamAggregateUtilization(totalActive, totalCapacity);
  assert.equal(agg, 4.86);
});
