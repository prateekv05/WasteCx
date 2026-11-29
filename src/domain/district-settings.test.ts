import { expect, it } from "vitest";
import { DISTRICTS } from "../db/seed/reference";

/** docs/BUSINESS_RULES.md "District settings": rules read these from the districts table. */
it.each([
  ["N", 48, "06:00:00", 2, 2000],
  ["S", 24, "07:00:00", 0, 2500],
])("district %s settings match the rules", (code, reportWindowHours, setoutTime, bulkFreeItems, bulkItemFeeCents) => {
  expect(DISTRICTS.find((d) => d.code === code)).toMatchObject({
    reportWindowHours,
    setoutTime,
    bulkFreeItems,
    bulkItemFeeCents,
    returnTripFeeCents: 1500,
    timezone: "America/Chicago",
  });
});
