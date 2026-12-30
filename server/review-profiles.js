export const profiles = {
  economy: { runs: 3, group: true, local: true, planner: false, repair: false, variations: 1 },
  balanced: { runs: 8, group: true, local: true, planner: true, repair: true, variations: 2 },
  explore: { runs: 16, group: true, local: true, planner: true, repair: true, variations: 3 },
  classic: { runs: 1000, group: false, local: false, planner: true, repair: true, variations: 1 },
};
export const modes = ['revise','explain','critique','propose','explore','handle'];
