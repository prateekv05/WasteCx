import { RolePage, SignedIn } from "@/components/signed-in";
import { requireRole } from "@/lib/current-session";

async function Staff() {
  await requireRole("staff");
  return (
    <SignedIn
      who="Service rep"
      detail="Greenfield Disposal staff"
      note="This screen arrives in a later build step."
    />
  );
}

export default function StaffPage() {
  return (
    <RolePage>
      <Staff />
    </RolePage>
  );
}
