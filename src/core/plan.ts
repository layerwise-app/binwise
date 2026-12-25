type Box = { x: number; y: number; width: number; height: number };

/** The first free place on a plan for a new shelf, with a walkway kept around it when there is room. */
export function freeSpot(plan: { planWidth: number; planHeight: number }, taken: Box[], width: number, height: number): { x: number; y: number } | null {
  for (const gap of [1, 0]) {
    for (let y = 1; y + height < plan.planHeight; y++) {
      for (let x = 1; x + width < plan.planWidth; x++) {
        if (!taken.some((box) => x < box.x + box.width + gap && x + width + gap > box.x && y < box.y + box.height + gap && y + height + gap > box.y)) return { x, y };
      }
    }
  }
  return null;
}

export const maxPlan = { width: 80, height: 60 };

/** Places a shelf, making the plan deeper, then wider, when it is full. Changes `plan`. */
export function placeBox(plan: { planWidth: number; planHeight: number }, taken: Box[], width: number, height: number): { x: number; y: number } {
  for (;;) {
    const spot = freeSpot(plan, taken, width, height);
    if (spot) return spot;
    if (plan.planHeight < maxPlan.height) plan.planHeight = Math.min(maxPlan.height, plan.planHeight + height + 1);
    else if (plan.planWidth < maxPlan.width) plan.planWidth = Math.min(maxPlan.width, plan.planWidth + width + 1);
    else return { x: 0, y: 0 };
  }
}
