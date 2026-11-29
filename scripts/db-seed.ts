/** pnpm db:seed [--target main|eval]: fills an empty, migrated database. */
import { assertDemoNow, seedDatabase } from "../src/db/seed/write.ts";
import { loadTarget } from "./target.ts";

const { name, url } = loadTarget();
assertDemoNow(process.env.DEMO_NOW);
const counts = await seedDatabase(url);
console.log(`Seeded ${name}.`);
console.table(counts);
