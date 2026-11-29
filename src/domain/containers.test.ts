import { expect, it } from "vitest";
import { containerRoute } from "./containers";

it.each([
  ["damaged", "ticket"],
  ["missing", "ticket"],
  ["wrong_size", "service_change"],
  ["extra", "service_change"],
] as const)("%s cart goes to %s", (issue, route) => {
  expect(containerRoute(issue)).toBe(route);
});
