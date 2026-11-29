/** docs/BUSINESS_RULES.md "Containers": repairs become tickets, size and count are service changes. */
export type ContainerIssue = "damaged" | "missing" | "wrong_size" | "extra";

export function containerRoute(issue: ContainerIssue): "ticket" | "service_change" {
  return issue === "damaged" || issue === "missing" ? "ticket" : "service_change";
}
