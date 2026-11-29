import { RolePage, SignedIn } from "@/components/signed-in";
import { requireRole } from "@/lib/current-session";
import { DEMO_PERSONAS } from "@/lib/demo-personas";

async function Customer() {
  const { accountNo } = await requireRole("customer");
  const persona = DEMO_PERSONAS.find((p) => p.accountNo === accountNo);
  return (
    <SignedIn
      who={persona?.name ?? accountNo}
      detail={`Customer account ${accountNo}`}
      note="Chat arrives in the next build step."
    />
  );
}

export default function CustomerPage() {
  return (
    <RolePage>
      <Customer />
    </RolePage>
  );
}
