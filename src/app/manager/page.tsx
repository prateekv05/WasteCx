import { RolePage, SignedIn } from "@/components/signed-in";
import { requireRole } from "@/lib/current-session";

async function Manager() {
  await requireRole("manager");
  return (
    <SignedIn
      who="CX manager"
      detail="Greenfield Disposal staff"
      note="This screen arrives in a later build step."
    />
  );
}

export default function ManagerPage() {
  return (
    <RolePage>
      <Manager />
    </RolePage>
  );
}
